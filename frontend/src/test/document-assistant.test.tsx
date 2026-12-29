import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentSourcesList } from "@/components/copilot/DocumentSourcesList";
import { Route } from "@/routes/documents";
import { documentsApi } from "@/lib/api/endpoints";
import type { DocumentRecord } from "@/lib/api/endpoints";

const useAuthMock = vi.hoisted(() => vi.fn());

vi.mock("@/components/AppLayout", () => ({
  AppLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/lib/auth/auth-context", () => ({
  useAuth: useAuthMock,
}));

const uploadedDocument: DocumentRecord = {
  id: "document-1",
  filename: "stored-document.pdf",
  original_filename: "Cold_Chain_SOP.pdf",
  mime_type: "application/pdf",
  file_size: 1024,
  checksum: "a".repeat(64),
  status: "COMPLETED",
  failure_reason: null,
  page_count: 2,
  uploaded_by: "user-1",
  uploaded_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

function isReactComponent(component: unknown): component is ComponentType {
  return typeof component === "function";
}

const documentsComponent: unknown = Route.options.component;

if (!isReactComponent(documentsComponent)) {
  throw new Error("The documents route component is unavailable.");
}

const DocumentsView = documentsComponent;

describe("RAG document assistant UI", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    useAuthMock.mockReturnValue({
      user: {
        permissions: ["documents.read", "documents.upload"],
      },
    });
    vi.spyOn(documentsApi, "list").mockResolvedValue([]);
    vi.spyOn(documentsApi, "upload").mockResolvedValue(uploadedDocument);
  });

  afterEach(() => {
    cleanup();
    queryClient.clear();
    vi.restoreAllMocks();
  });

  function renderDocuments() {
    return render(
      <QueryClientProvider client={queryClient}>
        <DocumentsView />
      </QueryClientProvider>,
    );
  }

  function getUploadInput(container: HTMLElement) {
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) {
      throw new Error("The document upload input is unavailable.");
    }
    return input;
  }

  it("rejects non-PDF selections in the document manager", () => {
    const { container } = renderDocuments();
    const input = getUploadInput(container);

    fireEvent.change(input, {
      target: {
        files: [new File(["notes"], "notes.txt", { type: "text/plain" })],
      },
    });

    expect(screen.getByText("Choose a PDF document to upload.")).toBeInTheDocument();
    expect(documentsApi.upload).not.toHaveBeenCalled();
  });

  it("uploads a selected PDF and displays the backend processing status", async () => {
    const { container } = renderDocuments();
    const file = new File(["%PDF-1.4 test"], "Cold_Chain_SOP.pdf", {
      type: "application/pdf",
    });
    fireEvent.change(getUploadInput(container), {
      target: { files: [file] },
    });

    fireEvent.click(screen.getByRole("button", { name: "Upload" }));

    expect(
      await screen.findByText(
        "Upload successful. Cold_Chain_SOP.pdf is COMPLETED.",
      ),
    ).toBeInTheDocument();
    expect(documentsApi.upload).toHaveBeenCalledWith(file, expect.anything());
    expect(documentsApi.list).toHaveBeenCalledTimes(2);
  });

  it("reports a failed ingestion as an error, not a successful upload", async () => {
    vi.spyOn(documentsApi, "upload").mockResolvedValue({
      ...uploadedDocument,
      status: "FAILED",
      failure_reason: "No extractable text was found in the document.",
    });
    const { container } = renderDocuments();
    fireEvent.change(getUploadInput(container), {
      target: { files: [new File(["%PDF-1.4"], "scan.pdf", { type: "application/pdf" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Upload" }));

    expect(
      await screen.findByText(/could not be processed: No extractable text was found/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Upload successful/)).not.toBeInTheDocument();
  });

  it("does not request or expose documents without read and upload permissions", () => {
    useAuthMock.mockReturnValue({ user: { permissions: [] } });

    renderDocuments();

    expect(
      screen.getByText("You do not have permission to view documents."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Choose PDF document" })).not.toBeInTheDocument();
    expect(documentsApi.list).not.toHaveBeenCalled();
  });

  it("renders only the server-provided document citation identity", () => {
    render(
      <DocumentSourcesList
        citations={[
          {
            document_id: "document-1",
            filename: "Cold_Chain_SOP.pdf",
            page_number: 12,
          },
        ]}
      />,
    );

    expect(screen.getByText("Cold_Chain_SOP.pdf")).toBeInTheDocument();
    expect(screen.getByText("— Page 12")).toBeInTheDocument();
  });

  it("shows an explicit no-evidence state when there are no validated citations", () => {
    render(<DocumentSourcesList citations={[]} />);

    expect(
      screen.getByText("No supporting document evidence was found for this answer."),
    ).toBeInTheDocument();
  });
});
