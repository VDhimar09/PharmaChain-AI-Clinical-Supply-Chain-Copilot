import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { inventoryApi, warehouseZonesApi } from "@/lib/api/endpoints";
import type { InventoryItem } from "@/lib/api/endpoints";
import { shouldRetryQuery } from "@/lib/api/retry";
import { ApiError } from "@/lib/api/types";
import { Route as InventoryRoute } from "@/routes/inventory";
import { Route as WarehouseRoute } from "@/routes/warehouse";

vi.mock("@/components/AppLayout", () => ({
  AppLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

function createItem(overrides: Partial<InventoryItem>): InventoryItem {
  return {
    id: "item-1",
    product_id: "product-1",
    zone_id: "zone-1",
    product_name: "Vaccine A",
    sku: "VAC-1",
    category: "Vaccine",
    temperature_requirement: "2–8°C",
    batch_number: "B-1",
    quantity: 1000,
    available_quantity: 700,
    reserved_quantity: 300,
    expiry_date: "2027-06-01",
    warehouse_zone: "Cold Storage A",
    status: "In Stock",
    ...overrides,
  };
}

function renderPage(component: unknown) {
  const Page = component as ComponentType;
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Page />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Inventory page", () => {
  it("lists every batch as soon as data loads, without touching a filter", async () => {
    vi.spyOn(inventoryApi, "list").mockResolvedValue([
      createItem({}),
      createItem({ id: "item-2", product_name: "Medicine B", category: "Medicine" }),
    ]);
    renderPage(InventoryRoute.options.component);

    expect(await screen.findByText("Vaccine A")).toBeInTheDocument();
    expect(screen.getByText("Medicine B")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Medicine" }));
    expect(screen.queryByText("Vaccine A")).not.toBeInTheDocument();
  });

  it("totals on-hand units but leaves expired stock out of available", async () => {
    vi.spyOn(inventoryApi, "list").mockResolvedValue([
      createItem({}),
      createItem({
        id: "item-2",
        quantity: 210,
        available_quantity: 146,
        reserved_quantity: 64,
        status: "Expired",
      }),
    ]);
    renderPage(InventoryRoute.options.component);

    expect(await screen.findByText("1,210")).toBeInTheDocument();
    expect(screen.getByText("700 available · 364 reserved")).toBeInTheDocument();
    expect(screen.getByText("Within 30 days · 1 already expired")).toBeInTheDocument();
  });

  it("shows no invented projections", async () => {
    vi.spyOn(inventoryApi, "list").mockResolvedValue([]);
    renderPage(InventoryRoute.options.component);

    expect(await screen.findByText("No inventory has been recorded yet.")).toBeInTheDocument();
    expect(screen.queryByText(/projected to stock out/)).not.toBeInTheDocument();
  });
});

describe("Warehouse page", () => {
  it("labels forecasting as unavailable and shows no invented projection", async () => {
    vi.spyOn(warehouseZonesApi, "list").mockResolvedValue([
      {
        id: "zone-1",
        name: "Cold Storage B",
        zone_type: "Cold Chain",
        capacity_units: 100,
        occupied_units: 72,
        temperature_min: -80,
        temperature_max: -60,
      },
    ]);
    vi.spyOn(warehouseZonesApi, "capacitySummary").mockResolvedValue({
      total_capacity: 100,
      occupied_capacity: 72,
      available_capacity: 28,
      occupancy_percentage: 72,
    });
    renderPage(WarehouseRoute.options.component);

    expect(await screen.findByText("No forecast")).toBeInTheDocument();
    expect(screen.getAllByText("No forecasting data").length).toBeGreaterThan(0);
    expect(screen.queryByText(/is projected to reach/)).not.toBeInTheDocument();
  });
});

describe("query retry policy", () => {
  it("never retries rejected requests and retries other failures once", () => {
    expect(shouldRetryQuery(0, new ApiError(403, "Forbidden"))).toBe(false);
    expect(shouldRetryQuery(0, new ApiError(503, "Unavailable"))).toBe(true);
    expect(shouldRetryQuery(1, new ApiError(503, "Unavailable"))).toBe(false);
    expect(shouldRetryQuery(0, new TypeError("Failed to fetch"))).toBe(true);
  });
});
