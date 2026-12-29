import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { EvidenceViewer } from "@/components/copilot/EvidenceViewer";

afterEach(cleanup);

describe("Copilot evidence panel", () => {
  it("shows evidence for the tool display names the API returns", () => {
    render(
      <EvidenceViewer
        evidence={{
          inventory: { low_stock_products: 3 },
          warehouse: {},
          shipments: { delayed_shipments: 2 },
          procurement: {},
          ai_insights: { executive_summary: { critical_alerts: 1 } },
        }}
        toolExecution={[
          { tool: "Inventory Tool", status: "SUCCESS", execution_time_ms: 1 },
          { tool: "Shipment Tool", status: "SUCCESS", execution_time_ms: 1 },
          { tool: "AI Insights Tool", status: "SUCCESS", execution_time_ms: 1 },
          { tool: "Warehouse Tool", status: "FAILED", execution_time_ms: 1 },
        ]}
      />,
    );

    expect(screen.getByText("low-stock products").textContent).toContain("3");
    expect(screen.getByText("delayed shipments").textContent).toContain("2");
    expect(screen.getByText("critical alerts").textContent).toContain("1");
    expect(screen.queryByText("Warehouse Tool")).toBeNull();
  });
});
