import { createFileRoute } from "@tanstack/react-router";
import { AppLayout } from "@/components/AppLayout";
import { Button } from "@/components/ui/button";
import {
  Boxes,
  Warehouse,
  Truck,
  AlertTriangle,
  Sparkles,
  Bot,
  ShieldAlert,
  CircleDot,
  ClipboardList,
  RefreshCw,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAiInsights, useDashboardSummary } from "@/lib/api/hooks";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Clinical Supply Chain Operations Center — PharmaChain" },
      {
        name: "description",
        content: "Supply chain inventory, shipments, warehouse capacity and procurement decisions.",
      },
    ],
  }),
  component: Dashboard,
});

function SectionHeader({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && (
          <div className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.22em] text-primary">
            {eyebrow}
          </div>
        )}
        <h2 className="text-[20px] font-bold tracking-tight text-foreground font-[family-name:var(--font-heading)]">
          {title}
        </h2>
        {subtitle && (
          <p className="mt-0.5 max-w-2xl text-[13px] text-muted-foreground">{subtitle}</p>
        )}
      </div>
      {action}
    </div>
  );
}

type Kpi = {
  label: string;
  value: string;
  unit?: string;
  caption: string;
  icon: React.ComponentType<{ className?: string }>;
  tint: string;
};

function ExecutiveKpiCard({ kpi }: { kpi: Kpi }) {
  const Icon = kpi.icon;
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-border/70 bg-card p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-border hover:shadow-[0_12px_32px_-16px_color-mix(in_oklab,var(--color-foreground)_22%,transparent)]">
      <div
        aria-hidden
        className="absolute inset-0 opacity-[0.06] transition-opacity group-hover:opacity-[0.1]"
        style={{
          background: `radial-gradient(120% 80% at 100% 0%, ${kpi.tint} 0%, transparent 55%)`,
        }}
      />
      <div className="relative">
        <span
          className="inline-flex size-9 items-center justify-center rounded-xl ring-1"
          style={{
            background: `color-mix(in oklab, ${kpi.tint} 14%, transparent)`,
            color: kpi.tint,
            borderColor: `color-mix(in oklab, ${kpi.tint} 25%, transparent)`,
          }}
        >
          <Icon className="size-4.5" />
        </span>
        <div className="mt-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {kpi.label}
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-[40px] leading-none font-bold tabular-nums tracking-tight font-[family-name:var(--font-heading)]">
              {kpi.value}
            </span>
            {kpi.unit && (
              <span className="text-[13px] font-medium text-muted-foreground">{kpi.unit}</span>
            )}
          </div>
          <div className="mt-1.5 text-[12px] text-muted-foreground">{kpi.caption}</div>
        </div>
      </div>
    </div>
  );
}

type Priority = {
  id: string;
  priority: "P1" | "P2" | "P3";
  tone: "critical" | "warning" | "healthy";
  icon: React.ComponentType<{ className?: string }>;
  category: string;
  title: string;
  rationale: string;
};

function PriorityCard({ priority }: { priority: Priority }) {
  const Icon = priority.icon;
  const tone =
    priority.tone === "critical"
      ? "border-destructive/30 text-destructive"
      : priority.tone === "warning"
        ? "border-warning/35 text-warning-foreground"
        : "border-border/60 text-success";

  return (
    <article
      className={`relative overflow-hidden rounded-2xl border bg-card p-5 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_16px_40px_-20px_color-mix(in_oklab,var(--color-primary)_28%,transparent)] ${tone}`}
    >
      <span
        className={`absolute left-0 top-0 bottom-0 w-1 ${
          priority.tone === "critical"
            ? "bg-destructive"
            : priority.tone === "warning"
              ? "bg-warning"
              : "bg-primary"
        }`}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-md border border-current/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
          <CircleDot className="size-2.5" />
          {priority.priority} · {priority.category}
        </span>
      </div>
      <div className="mt-4 flex items-start gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary/15 to-teal/15 text-primary ring-1 ring-primary/15">
          <Icon className="size-5" />
        </div>
        <h4 className="text-[15px] font-bold leading-snug tracking-tight text-foreground font-[family-name:var(--font-heading)]">
          {priority.title}
        </h4>
      </div>
      <p className="mt-3 text-[12.5px] leading-relaxed text-muted-foreground">
        {priority.rationale}
      </p>
    </article>
  );
}

function LoadingState() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" role="status" aria-live="polite">
      <span className="sr-only">Loading dashboard data</span>
      {[0, 1, 2, 3].map((item) => (
        <div
          key={item}
          className="h-36 animate-pulse rounded-2xl border border-border/70 bg-muted/40"
        />
      ))}
    </div>
  );
}

function ErrorState({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl border border-destructive/20 bg-destructive/[0.04] p-5">
      <div className="flex items-center gap-2 text-destructive">
        <AlertTriangle className="size-5" />
        <h3 className="font-semibold">{title}</h3>
      </div>
      <p className="text-sm text-muted-foreground">{message}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RefreshCw className="mr-2 size-3.5" />
        Retry
      </Button>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="rounded-2xl border border-border/70 bg-card p-8 text-center text-sm text-muted-foreground">
      {message}
    </div>
  );
}

function Dashboard() {
  const {
    data: dashboardSummary,
    isLoading: isDashboardLoading,
    isError: isDashboardError,
    error: dashboardError,
    refetch: refetchDashboard,
  } = useDashboardSummary();
  const {
    data: aiInsights,
    isLoading: isInsightsLoading,
    isError: isInsightsError,
    error: insightsError,
    refetch: refetchInsights,
  } = useAiInsights();

  const executiveKpis: Kpi[] = dashboardSummary
    ? [
        {
          label: "Total Inventory",
          value: dashboardSummary.total_inventory_units.toLocaleString(),
          unit: "units",
          caption: `${dashboardSummary.available_inventory_units.toLocaleString()} available · ${dashboardSummary.reserved_inventory_units.toLocaleString()} reserved`,
          icon: Boxes,
          tint: "var(--color-primary)",
        },
        {
          label: "Warehouse Occupancy",
          value: dashboardSummary.warehouse_occupancy.toLocaleString(),
          unit: "%",
          caption: `${dashboardSummary.warehouse_available_capacity.toLocaleString()} capacity units available`,
          icon: Warehouse,
          tint: "var(--color-teal)",
        },
        {
          label: "Incoming Shipments",
          value: dashboardSummary.incoming_shipments.toLocaleString(),
          unit: "inbound",
          caption: `${dashboardSummary.delayed_shipments.toLocaleString()} delayed`,
          icon: Truck,
          tint: "var(--color-info)",
        },
        {
          label: "Procurement Requests",
          value: dashboardSummary.procurement_requests.toLocaleString(),
          unit: "total",
          caption: `${dashboardSummary.low_stock_products.toLocaleString()} low-stock products`,
          icon: ClipboardList,
          tint: "var(--color-warning)",
        },
      ]
    : [];

  const alertItems: Priority[] =
    aiInsights?.alerts.map((alert, index) => ({
      id: `alert-${index}`,
      priority: (alert.severity === "HIGH"
        ? "P1"
        : alert.severity === "MEDIUM"
          ? "P2"
          : "P3") as Priority["priority"],
      tone: (alert.severity === "HIGH"
        ? "critical"
        : alert.severity === "MEDIUM"
          ? "warning"
          : "healthy") as Priority["tone"],
      icon: alert.severity === "HIGH" ? ShieldAlert : AlertTriangle,
      category: "Alert",
      title: alert.title,
      rationale: alert.message,
    })) ?? [];
  const recommendationItems: Priority[] =
    aiInsights?.recommendations.map((recommendation, index) => ({
      id: `recommendation-${index}`,
      priority: (recommendation.priority === "HIGH"
        ? "P1"
        : recommendation.priority === "MEDIUM"
          ? "P2"
          : "P3") as Priority["priority"],
      tone: (recommendation.priority === "HIGH"
        ? "critical"
        : recommendation.priority === "MEDIUM"
          ? "warning"
          : "healthy") as Priority["tone"],
      icon: Sparkles,
      category: "Recommendation",
      title: recommendation.title,
      rationale: recommendation.message,
    })) ?? [];

  const inventoryTrend = aiInsights?.trend_data.inventory ?? [];
  const shipmentTrend = aiInsights?.trend_data.shipments ?? [];
  const warehouseTrend = aiInsights?.trend_data.warehouse ?? [];
  const warehouseZones = aiInsights?.warehouse.occupancy ?? [];

  return (
    <AppLayout>
      <div className="space-y-7">
        <section>
          <div className="relative mb-5 overflow-hidden rounded-2xl border border-border/60 bg-gradient-to-br from-[color-mix(in_oklab,var(--color-primary)_8%,var(--color-card))] via-card to-[color-mix(in_oklab,var(--color-teal)_6%,var(--color-card))] p-6 md:p-7">
            <div
              aria-hidden
              className="absolute -right-20 -top-20 size-72 rounded-full opacity-30 blur-3xl"
              style={{
                background:
                  "radial-gradient(circle, color-mix(in oklab, var(--color-primary) 60%, transparent) 0%, transparent 70%)",
              }}
            />
            <div className="relative flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="mb-2 inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.22em] text-primary">
                  <span className="size-1.5 rounded-full bg-success" />
                  Operational snapshot
                </div>
                <h1 className="text-[26px] font-bold leading-tight tracking-tight text-foreground md:text-[30px] font-[family-name:var(--font-heading)]">
                  Clinical Supply Chain Operations Center
                </h1>
                <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-muted-foreground">
                  Inventory, shipment, warehouse capacity and procurement status from the backend.
                </p>
              </div>
            </div>
          </div>

          {isDashboardLoading ? (
            <LoadingState />
          ) : isDashboardError ? (
            <ErrorState
              title="Unable to load dashboard summary"
              message={
                dashboardError instanceof Error
                  ? dashboardError.message
                  : "The backend summary could not be loaded."
              }
              onRetry={() => void refetchDashboard()}
            />
          ) : executiveKpis.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {executiveKpis.map((kpi) => (
                <ExecutiveKpiCard key={kpi.label} kpi={kpi} />
              ))}
            </div>
          ) : (
            <EmptyState message="No dashboard summary data is available." />
          )}
        </section>

        <section className="relative">
          <div className="rounded-2xl border border-primary/15 bg-gradient-to-br from-card via-card to-[color-mix(in_oklab,var(--color-primary)_4%,var(--color-card))] p-5 shadow-[0_24px_60px_-32px_color-mix(in_oklab,var(--color-primary)_40%,transparent)] md:p-6">
            <div className="mb-5 flex items-center gap-3">
              <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-teal shadow-md shadow-primary/25 ring-1 ring-primary/20">
                <Bot className="size-5 text-primary-foreground" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[20px] font-bold tracking-tight font-[family-name:var(--font-heading)]">
                    Operational Alerts & Recommendations
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary/12 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                    <Sparkles className="size-2.5" />
                    Rule-based insights
                  </span>
                </div>
                <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                  All alerts and recommendations returned by the backend.
                </p>
              </div>
            </div>

            {isInsightsLoading ? (
              <LoadingState />
            ) : isInsightsError ? (
              <ErrorState
                title="Unable to load AI Insights"
                message={
                  insightsError instanceof Error
                    ? insightsError.message
                    : "The AI Insights backend response could not be loaded."
                }
                onRetry={() => void refetchInsights()}
              />
            ) : (
              <div className="space-y-6">
                <div>
                  <h3 className="mb-3 text-sm font-semibold text-foreground">Alerts</h3>
                  {alertItems.length > 0 ? (
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                      {alertItems.map((priority) => (
                        <PriorityCard key={priority.id} priority={priority} />
                      ))}
                    </div>
                  ) : (
                    <EmptyState message="No active alerts were generated." />
                  )}
                </div>
                <div>
                  <h3 className="mb-3 text-sm font-semibold text-foreground">Recommendations</h3>
                  {recommendationItems.length > 0 ? (
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                      {recommendationItems.map((priority) => (
                        <PriorityCard key={priority.id} priority={priority} />
                      ))}
                    </div>
                  ) : (
                    <EmptyState message="No recommendations were generated." />
                  )}
                </div>
              </div>
            )}
          </div>
        </section>

        <section>
          <SectionHeader
            eyebrow="Warehouse"
            title="Five Highest-Occupancy Zones"
            subtitle="Current occupied and available capacity derived from warehouse zones."
          />

          {isInsightsLoading ? (
            <LoadingState />
          ) : isInsightsError ? (
            <ErrorState
              title="Unable to load warehouse capacity"
              message="The AI Insights response could not provide current zone occupancy."
              onRetry={() => void refetchInsights()}
            />
          ) : warehouseZones.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {warehouseZones.map((zone) => (
                <div key={zone.id} className="rounded-xl border border-border/60 bg-card p-4">
                  <div className="text-[13px] font-semibold text-foreground">{zone.name}</div>
                  <div className="mt-1 text-[10.5px] text-muted-foreground">
                    {zone.temperature_min === null || zone.temperature_max === null
                      ? "Temperature range unavailable"
                      : `${zone.temperature_min}°C to ${zone.temperature_max}°C`}
                  </div>
                  <div className="mt-4 text-[26px] font-bold tabular-nums text-foreground">
                    {zone.occupancy_percentage}%
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${zone.occupancy_percentage}%` }}
                    />
                  </div>
                  <div className="mt-2 text-[10.5px] tabular-nums text-muted-foreground">
                    {zone.occupied_units.toLocaleString()} occupied ·{" "}
                    {zone.available_capacity.toLocaleString()} available
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState message="No warehouse zones are available." />
          )}
        </section>

        <section>
          <SectionHeader
            eyebrow="Backend trends"
            title="Recent Operational Trends"
            subtitle="Last six available monthly or zone aggregates returned by the backend."
          />

          {isInsightsLoading ? (
            <LoadingState />
          ) : isInsightsError ? (
            <ErrorState
              title="Unable to load operational trends"
              message="No trend data could be loaded from the AI Insights API."
              onRetry={() => void refetchInsights()}
            />
          ) : (
            <div className="grid gap-5 lg:grid-cols-2">
              <div className="rounded-2xl border border-border/70 bg-card p-5">
                <h3 className="text-[15px] font-bold tracking-tight font-[family-name:var(--font-heading)]">
                  Current Inventory Quantities Grouped by Record Receipt Date
                </h3>
                {inventoryTrend.length > 0 ? (
                  <div className="mt-4 h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={inventoryTrend}>
                        <CartesianGrid
                          stroke="var(--color-border)"
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }}
                        />
                        <YAxis tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }} />
                        <Tooltip />
                        <Area
                          name="Current quantity"
                          type="monotone"
                          dataKey="value"
                          stroke="var(--color-primary)"
                          fill="var(--color-primary)"
                          fillOpacity={0.12}
                        />
                        <Area
                          name="Available units"
                          type="monotone"
                          dataKey="secondary_value"
                          stroke="var(--color-teal)"
                          fill="var(--color-teal)"
                          fillOpacity={0.08}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-muted-foreground">
                    No inventory trend data is available.
                  </p>
                )}
              </div>

              <div className="rounded-2xl border border-border/70 bg-card p-5">
                <h3 className="text-[15px] font-bold tracking-tight font-[family-name:var(--font-heading)]">
                  Shipments by Expected-Arrival Month (Current Delayed Status)
                </h3>
                {shipmentTrend.length > 0 ? (
                  <div className="mt-4 h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={shipmentTrend}>
                        <CartesianGrid
                          stroke="var(--color-border)"
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }}
                        />
                        <YAxis tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }} />
                        <Tooltip />
                        <Bar
                          name="Shipments"
                          dataKey="value"
                          fill="var(--color-primary)"
                          radius={[6, 6, 0, 0]}
                        />
                        <Bar
                          name="Delayed"
                          dataKey="secondary_value"
                          fill="var(--color-warning)"
                          radius={[6, 6, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-muted-foreground">
                    No shipment trend data is available.
                  </p>
                )}
              </div>

              <div className="rounded-2xl border border-border/70 bg-card p-5 lg:col-span-2">
                <h3 className="text-[15px] font-bold tracking-tight font-[family-name:var(--font-heading)]">
                  Warehouse Occupied vs Available
                </h3>
                {warehouseTrend.length > 0 ? (
                  <div className="mt-4 h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={warehouseTrend}>
                        <CartesianGrid
                          stroke="var(--color-border)"
                          strokeDasharray="3 3"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }}
                        />
                        <YAxis tick={{ fill: "var(--color-muted-foreground)", fontSize: 11 }} />
                        <Tooltip />
                        <Bar
                          name="Occupied units"
                          dataKey="value"
                          fill="var(--color-primary)"
                          radius={[6, 6, 0, 0]}
                        />
                        <Bar
                          name="Available units"
                          dataKey="secondary_value"
                          fill="var(--color-teal)"
                          radius={[6, 6, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-muted-foreground">
                    No warehouse trend data is available.
                  </p>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </AppLayout>
  );
}
