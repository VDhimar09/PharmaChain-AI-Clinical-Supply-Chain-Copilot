import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Route } from "@/routes/shipments";
import { shipmentsApi } from "@/lib/api/endpoints";
import type { Shipment } from "@/lib/api/endpoints";

vi.mock("@/components/AppLayout", () => ({
  AppLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

function createShipment(overrides: Partial<Shipment>): Shipment {
  return {
    id: "internal-id-1",
    shipment_number: "SHP-1",
    shipment_type: "INBOUND",
    product_id: "product-1",
    supplier_id: "supplier-1",
    quantity: 100,
    status: "In Transit",
    expected_arrival: "2027-01-03T00:00:00",
    product_name: "Influenza Quadrivalent",
    supplier_name: "Supplier",
    ...overrides,
  };
}

function renderShipments(shipments: Shipment[]) {
  vi.spyOn(shipmentsApi, "list").mockResolvedValue(shipments);
  const Page = Route.options.component as ComponentType;
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Page />
    </QueryClientProvider>,
  );
}

describe("Shipments page", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows no made-up shipments when there is no data", async () => {
    renderShipments([]);

    expect(await screen.findByText("No shipments have been recorded yet.")).toBeInTheDocument();
    expect(screen.queryByText(/SHP-10239|SHP-10235/)).not.toBeInTheDocument();
  });

  it("labels only demo shipments and shows shipment numbers", async () => {
    renderShipments([
      createShipment({ id: "internal-id-1", shipment_number: "DEMO-SHP-003", status: "Delayed" }),
      createShipment({ id: "internal-id-2", shipment_number: "SHP-2" }),
    ]);

    const demoRow = (await screen.findByText("DEMO-SHP-003")).closest("tr");
    expect(demoRow).toHaveTextContent("Demo data");
    expect(screen.getByText("SHP-2").closest("tr")).not.toHaveTextContent("Demo data");
    expect(screen.queryByText("internal-id-1")).not.toBeInTheDocument();
  });

  it("searches by shipment number", async () => {
    renderShipments([
      createShipment({ id: "internal-id-1", shipment_number: "DEMO-SHP-003" }),
      createShipment({ id: "internal-id-2", shipment_number: "SHP-2" }),
    ]);

    await screen.findByText("DEMO-SHP-003");
    fireEvent.change(screen.getByPlaceholderText(/Search shipment/), {
      target: { value: "demo-shp" },
    });

    expect(screen.getByText("DEMO-SHP-003")).toBeInTheDocument();
    expect(screen.queryByText("SHP-2")).not.toBeInTheDocument();
  });
});
