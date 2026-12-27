"use client";

import * as React from "react";
import { TrendingUp, Printer, ShieldAlert } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/currency";
import { formatNumber } from "@/lib/utils";
import { toast } from "sonner";

export default function ProfitLossPage() {
  const [period, setPeriod] = React.useState<"DAILY" | "MONTHLY" | "YEARLY" | "CUSTOM">("MONTHLY");
  const [fromDate, setFromDate] = React.useState("");
  const [toDate, setToDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [data, setData] = React.useState<any>(null);
  const [forbidden, setForbidden] = React.useState(false);
  const [loading, setLoading] = React.useState(true);

  const loadReport = React.useCallback(async () => {
    try {
      setLoading(true);
      setForbidden(false);
      const q = new URLSearchParams({ period, to: toDate });
      if (period === "CUSTOM" && fromDate) q.set("from", fromDate);

      const res = await fetch(`/api/reports/profit-loss?${q.toString()}`);
      if (res.status === 403) {
        setForbidden(true);
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load P&L");
      setData(json);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [period, fromDate, toDate]);

  React.useEffect(() => {
    loadReport();
  }, [loadReport]);

  if (forbidden) {
    return (
      <Card className="max-w-lg mx-auto mt-16 border-danger/30">
        <CardContent className="p-8 text-center space-y-3">
          <ShieldAlert className="w-12 h-12 text-danger mx-auto" />
          <h2 className="text-lg font-bold">Access Restricted (Owner / Authorized Roles Only)</h2>
          <p className="text-sm text-muted-foreground">
            Your user role does not have permission (<code>profit_loss.view</code>) to view landed costs and profit &amp; loss statements.
          </p>
        </CardContent>
      </Card>
    );
  }

  const s = data?.summary;

  return (
    <div className="space-y-6 max-w-6xl mx-auto animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <TrendingUp className="w-6 h-6 text-primary" />
            Profit &amp; Loss Statement (Batch COGS)
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            {data?.accountingBasis || "Calculated from confirmed sales, batch/lot landed COGS, and recorded expenses"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(["DAILY", "MONTHLY", "YEARLY", "CUSTOM"] as const).map((p) => (
            <Button key={p} size="sm" variant={period === p ? "default" : "outline"} onClick={() => setPeriod(p)}>
              {p}
            </Button>
          ))}
          {period === "CUSTOM" && (
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
            />
          )}
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
          />
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1" /> Print
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-muted-foreground">Calculating statement from ledger...</div>
      ) : s ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <Card className="border-l-4 border-l-primary">
              <CardContent className="p-4">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Net Revenue</p>
                <p className="text-2xl font-bold font-mono mt-1">{formatMoney(s.netRevenue, "BDT")}</p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Collected (memo): {formatMoney(s.cashCollectedMemo, "BDT")}
                </p>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-amber-500">
              <CardContent className="p-4">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Batch COGS</p>
                <p className="text-2xl font-bold font-mono text-amber-500 mt-1">{formatMoney(s.totalCogs, "BDT")}</p>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-success">
              <CardContent className="p-4">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Gross Profit ({s.grossMarginPct}%)</p>
                <p className="text-2xl font-bold font-mono text-success mt-1">{formatMoney(s.grossProfit, "BDT")}</p>
              </CardContent>
            </Card>
            <Card className={`border-l-4 ${s.netProfit >= 0 ? "border-l-blue-500" : "border-l-danger"}`}>
              <CardContent className="p-4">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Net Profit ({s.netMarginPct}%)</p>
                <p className={`text-2xl font-bold font-mono mt-1 ${s.netProfit >= 0 ? "text-blue-500" : "text-danger"}`}>
                  {formatMoney(s.netProfit, "BDT")}
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="border-b border-border pb-3">
              <CardTitle className="text-base">
                Income Statement ({data.fromDate} to {data.toDate})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-border text-sm">
              <div className="p-4 space-y-2">
                <p className="text-xs font-bold uppercase text-muted-foreground">1. Revenue</p>
                <div className="flex justify-between">
                  <span>Gross Sales</span>
                  <span className="font-mono">{formatMoney(s.grossSales, "BDT")}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Less: Discounts</span>
                  <span className="font-mono text-danger">-{formatMoney(s.discounts, "BDT")}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Less: Sales Returns</span>
                  <span className="font-mono text-danger">-{formatMoney(s.returnCredits, "BDT")}</span>
                </div>
                <div className="flex justify-between font-bold pt-2 border-t border-border">
                  <span>Net Sales Revenue</span>
                  <span className="font-mono text-primary">{formatMoney(s.netRevenue, "BDT")}</span>
                </div>
              </div>

              <div className="p-4 space-y-2">
                <p className="text-xs font-bold uppercase text-muted-foreground">2. Cost of Goods Sold (Batch Landed Cost)</p>
                <div className="flex justify-between">
                  <span>Allocated Batch COGS</span>
                  <span className="font-mono">{formatMoney(s.totalCogs, "BDT")}</span>
                </div>
                <div className="flex justify-between font-bold text-success pt-2 border-t border-border">
                  <span>Gross Profit</span>
                  <span className="font-mono">{formatMoney(s.grossProfit, "BDT")}</span>
                </div>
              </div>

              <div className="p-4 space-y-2">
                <p className="text-xs font-bold uppercase text-muted-foreground">3. Operating Expenses</p>
                {Object.keys(data.expenseByCategory).length === 0 ? (
                  <p className="text-xs text-muted-foreground">No expenses recorded in this period.</p>
                ) : (
                  Object.entries(data.expenseByCategory).map(([cat, amt]: [string, any]) => (
                    <div key={cat} className="flex justify-between text-muted-foreground">
                      <span>{cat}</span>
                      <span className="font-mono">{formatMoney(amt, "BDT")}</span>
                    </div>
                  ))
                )}
                <div className="flex justify-between font-bold text-danger pt-2 border-t border-border">
                  <span>Total Operating Expenses</span>
                  <span className="font-mono">-{formatMoney(s.totalExpenses, "BDT")}</span>
                </div>
              </div>

              <div className="p-5 flex justify-between items-center text-lg font-bold">
                <span>Net Operating Profit / (Loss)</span>
                <span className={`font-mono ${s.netProfit >= 0 ? "text-success" : "text-danger"}`}>
                  {formatMoney(s.netProfit, "BDT")}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Product-Wise Landed Cost &amp; Profit Breakdown</CardTitle>
              <CardDescription>Real unit landed cost vs selling price for every product sold in period</CardDescription>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/40 uppercase text-muted-foreground">
                    <th className="px-4 py-2.5 text-left">Product</th>
                    <th className="px-4 py-2.5 text-right">Qty Sold</th>
                    <th className="px-4 py-2.5 text-right">Avg Landed Cost</th>
                    <th className="px-4 py-2.5 text-right">Avg Sell Price</th>
                    <th className="px-4 py-2.5 text-right">Revenue</th>
                    <th className="px-4 py-2.5 text-right">COGS</th>
                    <th className="px-4 py-2.5 text-right">Gross Profit</th>
                    <th className="px-4 py-2.5 text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.productBreakdown.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-muted-foreground">No confirmed sales in selected period.</td>
                    </tr>
                  ) : (
                    data.productBreakdown.map((p: any) => (
                      <tr key={p.productId}>
                        <td className="px-4 py-2.5 font-medium">{p.name}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatNumber(p.qtySold, 2)}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatMoney(p.avgLandedCost, "BDT")}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatMoney(p.avgSellingPrice, "BDT")}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatMoney(p.revenue, "BDT")}</td>
                        <td className="px-4 py-2.5 text-right font-mono">{formatMoney(p.cogs, "BDT")}</td>
                        <td className={`px-4 py-2.5 text-right font-mono font-bold ${p.grossProfit >= 0 ? "text-success" : "text-danger"}`}>
                          {formatMoney(p.grossProfit, "BDT")}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono">{p.marginPct}%</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}
