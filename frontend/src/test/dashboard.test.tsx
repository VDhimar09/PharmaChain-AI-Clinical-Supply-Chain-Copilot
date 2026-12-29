import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Route } from "@/routes/index";
import { aiInsightsApi, dashboardApi } from "@/lib/api/endpoints";
import type { AIInsightsResponse, DashboardSummary } from "@/lib/api/endpoints";

vi.mock("@/components/AppLayout", () => ({
  AppLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const dashboardSummary: DashboardSummary = {
  total_inventory_units: 12400,
  available_inventory_units: 10000,
  reserved_inventory_units: 2400,
  low_stock_products: 1,
  warehouse_occupancy: 45.5,
  warehouse_available_capacity: 5000,
  incoming_shipments: 3,
  outgoing_shipments: 1,
  delayed_shipments: 1,
  procurement_requests: 2,
};

function createDashboardSummary(): DashboardSummary {
  return {
    total_inventory_units: 0,
    available_inventory_units: 0,
    reserved_inventory_units: 0,
    low_stock_products: 0,
    warehouse_occupancy: 0,
    warehouse_available_capacity: 0,
    incoming_shipments: 0,
    outgoing_shipments: 0,
    delayed_shipments: 0,
    procurement_requests: 0,
  };
}

function createAiInsights(
  overrides: {
    alerts?: AIInsightsResponse["alerts"];
    recommendations?: AIInsightsResponse["recommendations"];
    occupancy?: AIInsightsResponse["warehouse"]["occupancy"];
  } = {},
): AIInsightsResponse {
  return {
    generated_at: "2026-12-24T00:00:00Z",
    confidence: 80,
    executive_summary: {
      inventory_value: 0,
      warehouse_utilisation: 0,
      pending_procurements: 0,
      critical_alerts: 0,
    },
    inventory: {
      low_stock: [],
      overstock: [],
      near_expiry: [],
      fast_moving: [],
      slow_moving: [],
    },
    warehouse: {
      occupancy: overrides.occupancy ?? [],
      cold_chain: [],
      available_capacity: [],
    },
    shipments: {
      incoming: [],
      outgoing: [],
      delayed: [],
    },
    procurement: {
      pending: [],
      approved: [],
      rejected: [],
    },
    alerts: overrides.alerts ?? [],
    recommendations: overrides.recommendations ?? [],
    trend_data: {
      inventory: [],
      shipments: [],
      warehouse: [],
    },
  };
}

function isReactComponent(component: unknown): component is ComponentType {
  return typeof component === "function";
}

const dashboardComponent: unknown = Route.options.component;

if (!isReactComponent(dashboardComponent)) {
  throw new Error("The dashboard route component is unavailable.");
}

const DashboardView = dashboardComponent;

describe("dashboard route", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });
  });

  afterEach(() => {
    cleanup();
    queryClient.clear();
    vi.restoreAllMocks();
  });

  function renderDashboard() {
    return render(
      <QueryClientProvider client={queryClient}>
        <DashboardView />
      </QueryClientProvider>,
    );
  }

  it("shows the loading state while dashboard requests are pending", () => {
    vi.spyOn(dashboardApi, "getSummary").mockReturnValue(
      new Promise<DashboardSummary>(() => undefined),
    );
    vi.spyOn(aiInsightsApi, "get").mockReturnValue(
      new Promise<AIInsightsResponse>(() => undefined),
    );

    renderDashboard();

    expect(screen.getAllByRole("status").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Loading dashboard data").length).toBeGreaterThan(0);
  });

  it("renders dashboard metrics, alerts, recommendations, and zones from API responses", async () => {
    vi.spyOn(dashboardApi, "getSummary").mockResolvedValue(dashboardSummary);
    vi.spyOn(aiInsightsApi, "get").mockResolvedValue(
      createAiInsights({
        alerts: [
          {
            severity: "HIGH",
            title: "Low stock risk",
            message: "One product is below safety stock.",
          },
        ],
        recommendations: [
          {
            priority: "MEDIUM",
            title: "Increase safety stock",
            message: "Review replenishment coverage.",
          },
        ],
        occupancy: [
          {
            id: "zone-1",
            name: "Cold Storage North",
            zone_type: "Cold Chain",
            capacity_units: 100,
            occupied_units: 40,
            available_capacity: 60,
            occupancy_percentage: 40,
            temperature_min: 2,
            temperature_max: 8,
            status: "Healthy",
          },
        ],
      }),
    );

    renderDashboard();

    expect(await screen.findByText("12,400")).toBeInTheDocument();
    expect(screen.getByText("10,000 available · 2,400 reserved")).toBeInTheDocument();
    expect(screen.getByText("Low stock risk")).toBeInTheDocument();
    expect(screen.getByText("Increase safety stock")).toBeInTheDocument();
    expect(screen.getByText("Cold Storage North")).toBeInTheDocument();
    expect(screen.getByText("40%")).toBeInTheDocument();
  });

  it("shows retryable error states when API requests fail", async () => {
    vi.spyOn(dashboardApi, "getSummary").mockRejectedValue(new Error("Dashboard request failed"));
    vi.spyOn(aiInsightsApi, "get").mockRejectedValue(new Error("Insights request failed"));

    renderDashboard();

    expect(await screen.findByText("Unable to load dashboard summary")).toBeInTheDocument();
    expect(screen.getByText("Unable to load AI Insights")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Retry" }).length).toBeGreaterThan(0);
  });

  it("shows zero values and empty states when the API returns no records", async () => {
    vi.spyOn(dashboardApi, "getSummary").mockResolvedValue(createDashboardSummary());
    vi.spyOn(aiInsightsApi, "get").mockResolvedValue(createAiInsights());

    renderDashboard();

    expect(await screen.findByText("No active alerts were generated.")).toBeInTheDocument();
    expect(screen.getByText("No recommendations were generated.")).toBeInTheDocument();
    expect(screen.getByText("No warehouse zones are available.")).toBeInTheDocument();
    expect(screen.getByText("No inventory trend data is available.")).toBeInTheDocument();
    expect(screen.getByText("No shipment trend data is available.")).toBeInTheDocument();
    expect(screen.getByText("No warehouse trend data is available.")).toBeInTheDocument();
    expect(screen.getAllByText("0").length).toBeGreaterThan(0);
    expect(screen.queryByText("Unavailable")).not.toBeInTheDocument();
  });
});
