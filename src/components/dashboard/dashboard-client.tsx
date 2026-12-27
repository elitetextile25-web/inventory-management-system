"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  TrendingUp,
  DollarSign,
  Wallet,
  Package,
  AlertTriangle,
  ReceiptText,
  Truck,
  Ship,
  Clock,
  CheckSquare,
  Users,
  ArrowDownLeft,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { formatDate, formatNumber } from "@/lib/utils";

export function DashboardClient({
  data,
  initialFrom = "",
  initialTo = "",
}: {
  data: any;
  initialFrom?: string;
  initialTo?: string;
}) {
  const router = useRouter();
  const [from, setFrom] = React.useState(initialFrom);
  const [to, setTo] = React.useState(initialTo);

  const k = data?.kpis || {};
  const canViewProfit = Boolean(data?.canViewProfit);
  const lowStock = data?.lowStockProducts || [];
  const recentSales = data?.recentSales || [];
  const trend = data?.monthlySalesTrend || [];
  const shipmentByStatus = data?.shipmentByStatus || {};

  const applyDateFilter = () => {
    const p = new URLSearchParams();
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    router.push(`/dashboard${p.toString() ? `?${p.toString()}` : ""}`);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header + Date Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Business Ledger &amp; Operations Dashboard</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Live database figures across inventory, RMB/BDT payables, receivables, shipments, and accounts
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs"
          />
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs"
          />
          <Button size="sm" variant="outline" onClick={applyDateFilter}>
            Filter Period
          </Button>
        </div>
      </div>

      {/* Real Actionable KPI Cards (Linked to detail pages) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link href="/dues" className="block group">
          <Card className="border-l-4 border-l-danger hover:border-primary/50 transition-all">
            <CardContent className="p-4">
              <div className="flex justify-between items-start">
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Customer Market Due</p>
                  <p className="text-xl font-bold font-mono text-danger mt-1">{formatMoney(k.marketDue || 0, "BDT")}</p>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Overdue (&gt;30d): {formatMoney(k.overdueCustomerDue || 0, "BDT")}
                  </p>
                </div>
                <Users className="w-5 h-5 text-danger" />
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/dues?tab=suppliers" className="block group">
          <Card className="border-l-4 border-l-purple-500 hover:border-primary/50 transition-all">
            <CardContent className="p-4">
              <div className="flex justify-between items-start">
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Supplier Payable (RMB / BDT)</p>
                  <p className="text-lg font-bold font-mono text-purple-500 mt-1">
                    {formatMoney(k.supplierDueRmb || 0, "RMB")}
                  </p>
                  <p className="text-sm font-bold font-mono text-amber-500">
                    {formatMoney(k.supplierDueBdt || 0, "BDT")}
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Overdue bills: {k.overdueSupplierCount || 0}
                  </p>
                </div>
                <Truck className="w-5 h-5 text-purple-500" />
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/batches" className="block group">
          <Card className="border-l-4 border-l-primary hover:border-primary/50 transition-all">
            <CardContent className="p-4">
              <div className="flex justify-between items-start">
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Available Stock</p>
                  <p className="text-xl font-bold font-mono mt-1">{formatNumber(k.availableStockQty || 0, 2)} units</p>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    {canViewProfit
                      ? `Landed Value: ${formatMoney(k.availableStockValue || 0, "BDT")}`
                      : "Valuation restricted"}
                  </p>
                </div>
                <Package className="w-5 h-5 text-primary" />
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/shipments" className="block group">
          <Card className="border-l-4 border-l-amber-500 hover:border-primary/50 transition-all">
            <CardContent className="p-4">
              <div className="flex justify-between items-start">
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">In-Transit &amp; Pending GRN</p>
                  <p className="text-xl font-bold font-mono text-amber-500 mt-1">
                    {formatNumber(k.inTransitQty || 0, 2)} in transit
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    {k.activeShipmentsCount || 0} active shipments · {k.pendingGrns || 0} pending GRNs
                  </p>
                </div>
                <Ship className="w-5 h-5 text-amber-500" />
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/sales" className="block group">
          <Card className="border-l-4 border-l-blue-500 hover:border-primary/50 transition-all">
            <CardContent className="p-4">
              <div className="flex justify-between items-start">
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Today&apos;s Sales (Invoiced)</p>
                  <p className="text-xl font-bold font-mono mt-1">{formatMoney(k.salesToday || 0, "BDT")}</p>
                  <p className="text-[11px] text-muted-foreground mt-1">{k.salesTodayCount || 0} invoice(s) today</p>
                </div>
                <ReceiptText className="w-5 h-5 text-blue-500" />
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/accounts" className="block group">
          <Card className="border-l-4 border-l-success hover:border-primary/50 transition-all">
            <CardContent className="p-4">
              <div className="flex justify-between items-start">
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Today&apos;s Collections</p>
                  <p className="text-xl font-bold font-mono text-success mt-1">{formatMoney(k.collectionsToday || 0, "BDT")}</p>
                  <p className="text-[11px] text-muted-foreground mt-1">Receipts separated from sales</p>
                </div>
                <ArrowDownLeft className="w-5 h-5 text-success" />
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link href="/expenses" className="block group">
          <Card className="border-l-4 border-l-rose-500 hover:border-primary/50 transition-all">
            <CardContent className="p-4">
              <div className="flex justify-between items-start">
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Today&apos;s Expenses</p>
                  <p className="text-xl font-bold font-mono text-rose-500 mt-1">{formatMoney(k.expensesToday || 0, "BDT")}</p>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Period Exp: {formatMoney(k.periodExpensesTotal || 0, "BDT")}
                  </p>
                </div>
                <Wallet className="w-5 h-5 text-rose-500" />
              </div>
            </CardContent>
          </Card>
        </Link>

        {canViewProfit ? (
          <Link href="/reports/profit-loss" className="block group">
            <Card className="border-l-4 border-l-teal-500 hover:border-primary/50 transition-all">
              <CardContent className="p-4">
                <div className="flex justify-between items-start">
                  <div>
                    <p className="text-xs font-semibold uppercase text-muted-foreground">Period Gross / Net Profit</p>
                    <p className="text-lg font-bold font-mono text-success mt-1">
                      GP: {formatMoney(k.grossProfit || 0, "BDT")}
                    </p>
                    <p className="text-xs font-mono text-muted-foreground">
                      NP: {formatMoney(k.netProfit || 0, "BDT")}
                    </p>
                  </div>
                  <TrendingUp className="w-5 h-5 text-teal-500" />
                </div>
              </CardContent>
            </Card>
          </Link>
        ) : (
          <Link href="/approvals" className="block group">
            <Card className="border-l-4 border-l-teal-500 hover:border-primary/50 transition-all">
              <CardContent className="p-4">
                <div className="flex justify-between items-start">
                  <div>
                    <p className="text-xs font-semibold uppercase text-muted-foreground">Pending Approvals</p>
                    <p className="text-xl font-bold font-mono mt-1">{k.pendingApprovals || 0}</p>
                    <p className="text-[11px] text-muted-foreground mt-1">GRNs, reconciliations &amp; adjustments</p>
                  </div>
                  <CheckSquare className="w-5 h-5 text-teal-500" />
                </div>
              </CardContent>
            </Card>
          </Link>
        )}
      </div>

      {/* Charts + Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-base">
              Confirmed Sales Trend (BDT)
              <span className="text-xs font-normal text-muted-foreground">Last 6 months</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {trend.length === 0 ? (
              <div className="h-[240px] flex items-center justify-center text-sm text-muted-foreground">
                No confirmed sales trend data in the last 6 months yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={240}>
                <AreaChart data={trend} margin={{ top: 5, right: 10, left: 10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(220 13% 91%)" />
                  <XAxis dataKey="month" tick={{ fontSize: 12, fill: "#9ca3af" }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 12, fill: "#9ca3af" }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `৳${(v / 1000).toFixed(0)}k`}
                  />
                  <Tooltip formatter={(v: any) => [formatMoney(v, "BDT"), "Confirmed Sales"]} />
                  <Area type="monotone" dataKey="sales" stroke="#3b82f6" fill="url(#salesGrad)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-base text-warning">
              <AlertTriangle className="w-4 h-4" />
              Low Stock Alerts ({lowStock.length})
            </CardTitle>
            <Link href="/reports/low-stock" className="text-xs text-primary hover:underline">View all</Link>
          </CardHeader>
          <CardContent className="p-0">
            {lowStock.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted-foreground">All active products are above minimum stock.</p>
            ) : (
              <div className="divide-y divide-border">
                {lowStock.slice(0, 6).map((item: any) => (
                  <Link
                    key={item.id}
                    href={`/products/${item.id}`}
                    className="flex items-center justify-between px-5 py-2.5 hover:bg-muted/30"
                  >
                    <div>
                      <p className="text-sm font-medium truncate max-w-[160px]">{item.name}</p>
                      <p className="text-xs text-muted-foreground font-mono">{item.sku}</p>
                    </div>
                    <div className="text-right">
                      <p className={`text-sm font-bold font-mono ${Number(item.quantity) <= 0 ? "text-danger" : "text-warning"}`}>
                        {formatNumber(item.quantity, 1)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">Min: {item.minimumStock}</p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Bottom Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Recent Sales Invoices</CardTitle>
            <Link href="/sales" className="text-xs text-primary hover:underline">All invoices</Link>
          </CardHeader>
          <CardContent className="p-0">
            {recentSales.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted-foreground">No sales invoices yet.</p>
            ) : (
              <div className="divide-y divide-border">
                {recentSales.map((sale: any) => (
                  <Link
                    key={sale.id}
                    href={`/sales/${sale.id}`}
                    className="flex items-center justify-between px-5 py-3 hover:bg-muted/30"
                  >
                    <div>
                      <p className="text-sm font-mono font-medium">{sale.invoiceNumber}</p>
                      <p className="text-xs text-muted-foreground">
                        {sale.customer?.name || "Walk-in"} · {formatDate(sale.saleDate)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-mono font-semibold">{formatMoney(sale.grandTotal, "BDT")}</p>
                      <StatusBadge status={sale.status} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Active Shipments &amp; Approvals</CardTitle>
            <Link href="/approvals" className="text-xs text-primary hover:underline">
              Approvals Queue ({k.pendingApprovals || 0})
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {Object.keys(shipmentByStatus).length === 0 ? (
                <p className="text-xs text-muted-foreground">No active import shipments in transit.</p>
              ) : (
                Object.entries(shipmentByStatus).map(([status, count]: [string, any]) => (
                  <Badge key={status} variant="outline" className="text-xs py-1 px-2.5">
                    {status.replace(/_/g, " ")}: {count}
                  </Badge>
                ))
              )}
            </div>
            <div className="pt-3 border-t border-border grid grid-cols-2 gap-3 text-xs">
              <Link href="/approvals" className="p-3 rounded-lg bg-muted/50 hover:bg-muted flex justify-between items-center">
                <span>Pending Approvals</span>
                <span className="font-bold font-mono">{k.pendingApprovals || 0}</span>
              </Link>
              <Link href="/goods-receipts" className="p-3 rounded-lg bg-muted/50 hover:bg-muted flex justify-between items-center">
                <span>Pending GRNs</span>
                <span className="font-bold font-mono">{k.pendingGrns || 0}</span>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
