import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Route } from "@/routes/assistant";
import { procurementAiApi, productsApi, suppliersApi } from "@/lib/api/endpoints";
import type { Product, ProcurementAnalysisResponse, Supplier } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/types";

vi.mock("@/components/AppLayout", () => ({
  AppLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const product: Product = {
  id: "product-1",
  sku: "VAC-001",
  name: "Vaccine A",
  category: "Vaccine",
  description: "Test vaccine",
  dosage_form: "Injection",
  unit_of_measure: "unit",
  temperature_min: 2,
  temperature_max: 8,
  shelf_life_days: 420,
  safety_stock: 100,
  supplier_id: "supplier-1",
};

const supplier: Supplier = {
  id: "supplier-1",
  name: "Supplier A",
  country: "US",
  contact_person: "Supply Contact",
  email: "supplier@example.test",
  phone: "555-0100",
  lead_time_days: 5,
  reliability_score: 0.95,
};

function createAnalysisResponse(
  overrides: {
    availableUnits?: number;
    belowSafetyStock?: boolean;
  } = {},
): ProcurementAnalysisResponse {
  const availableUnits = overrides.availableUnits ?? 500;
  const belowSafetyStock = overrides.belowSafetyStock ?? false;

  return {
    request_details: {
      product_id: product.id,
      product_name: product.name,
      supplier_id: supplier.id,
      supplier_name: supplier.name,
      requested_quantity: 500,
      temperature_min: product.temperature_min,
      temperature_max: product.temperature_max,
      safety_stock: product.safety_stock,
      shelf_life_days: product.shelf_life_days,
    },
    decision: "APPROVE",
    confidence: 92,
    tool_execution: [],
    reasoning: [
      {
        step: "Inventory Check",
        status: "PASS",
        message: `${availableUnits} units available for requested quantity 500.`,
      },
    ],
    evidence: {
      inventory: {
        available_units: availableUnits,
        requested_quantity: 500,
        safety_stock: product.safety_stock,
        below_safety_stock: belowSafetyStock,
      },
      warehouse: {
        recommended_zone: "Cold Storage A",
        current_occupancy_percent: 40,
        projected_occupancy_percent: 60,
        available_capacity_units: 1000,
      },
      shipments: {
        incoming_shipments: 0,
        incoming_units: 0,
        conflict_detected: false,
      },
      supplier: {
        supplier_name: supplier.name,
        reliability_score: supplier.reliability_score,
        lead_time_days: supplier.lead_time_days,
      },
      cold_chain: {
        compatible: true,
        temperature_min: product.temperature_min,
        temperature_max: product.temperature_max,
        zone_name: "Cold Storage A",
      },
      procurement: {
        demand_forecast: belowSafetyStock
          ? "Current inventory is at or below safety stock."
          : "Projected inventory remains above safety stock.",
        shelf_life_valid: true,
        shelf_life_days: product.shelf_life_days,
      },
    },
    recommendation: "Approve procurement request.",
    summary: "All procurement validation checks passed.",
    explanation: "Capacity available. Temperature requirements satisfied.",
  };
}

function isReactComponent(component: unknown): component is ComponentType {
  return typeof component === "function";
}

const assistantComponent: unknown = Route.options.component;

if (!isReactComponent(assistantComponent)) {
  throw new Error("The procurement assistant route component is unavailable.");
}

const AssistantView = assistantComponent;

describe("AI procurement workflow", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    vi.spyOn(productsApi, "list").mockResolvedValue([product]);
    vi.spyOn(suppliersApi, "list").mockResolvedValue([supplier]);
  });

  afterEach(() => {
    cleanup();
    queryClient.clear();
    vi.restoreAllMocks();
  });

  function renderAssistant() {
    return render(
      <QueryClientProvider client={queryClient}>
        <AssistantView />
      </QueryClientProvider>,
    );
  }

  async function submitAnalysis() {
    const analyzeButton = screen.getByRole("button", { name: /Analyze Procurement/ });
    await waitFor(() => expect(analyzeButton).toBeEnabled());
    fireEvent.click(analyzeButton);
  }

  it("submits selected product and supplier and renders the backend recommendation", async () => {
    vi.spyOn(procurementAiApi, "analyze").mockResolvedValue(createAnalysisResponse());

    renderAssistant();
    await submitAnalysis();

    expect(await screen.findByText("Approve procurement request.")).toBeInTheDocument();
    expect(screen.getByText("All procurement validation checks passed.")).toBeInTheDocument();
    expect(procurementAiApi.analyze).toHaveBeenCalledWith(
      {
        product_id: product.id,
        supplier_id: supplier.id,
        requested_quantity: 500,
      },
      expect.anything(),
    );
  });

  it("shows low available stock evidence alongside the backend recommendation", async () => {
    vi.spyOn(procurementAiApi, "analyze").mockResolvedValue(
      createAnalysisResponse({ availableUnits: 20, belowSafetyStock: true }),
    );

    renderAssistant();
    await submitAnalysis();

    expect(await screen.findByText("Approve procurement request.")).toBeInTheDocument();
    const availableUnitsRow = screen.getByText("Available units").closest("div");
    const lowStockRow = screen.getByText("Below safety stock").closest("div");

    if (!availableUnitsRow || !lowStockRow) {
      throw new Error("Inventory evidence rows were not rendered.");
    }

    expect(within(availableUnitsRow).getByText("20")).toBeInTheDocument();
    expect(within(lowStockRow).getByText("Yes")).toBeInTheDocument();
  });

  it("shows an API validation error returned by procurement analysis", async () => {
    vi.spyOn(procurementAiApi, "analyze").mockRejectedValue(
      new ApiError(400, "Request validation failed", {
        detail: "Requested quantity must be greater than zero",
      }),
    );

    renderAssistant();
    await submitAnalysis();

    expect(
      await screen.findByText("Requested quantity must be greater than zero"),
    ).toBeInTheDocument();
  });
});
