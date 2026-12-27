"use client";

import * as React from "react";
import Link from "next/link";
import { FileSpreadsheet, Printer, Download } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/currency";
import { formatDate, formatNumber } from "@/lib/utils";
import { toast } from "sonner";

const REPORT_TYPES = [
  { key: "CLIENT_TOP", label: "All Client Top Ledger" },
  { key: "SUPPLIER_TOP", label: "All Supplier Top Ledger (BDT & RMB)" },
  { key: "EMPLOYEE_TOP", label: "All Employee Top Ledger" },
  { key: "RECEIPTS_PAYMENTS", label: "Receipts & Payments Report" },
  { key: "REVENUE_BALANCE", label: "Revenue / Balance Statement" },
  { key: "STOCK_SHIPMENT", label: "Stock & Shipment Report" },
];

export default function LedgersCenterPage() {
  const [reportType, setReportType] = React.useState("CLIENT_TOP");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [data, setData] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(true);

  const loadReport = React.useCallback(async () => {
    try {
      setLoading(true);
      const q = new URLSearchParams({ type: reportType });
      if (from) q.set("from", from);
      if (to) q.set("to", to);
      const res = await fetch(`/api/reports/ledgers?${q.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load report");
      setData(json);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [reportType, from, to]);

  React.useEffect(() => {
    loadReport();
  }, [loadReport]);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <FileSpreadsheet className="w-6 h-6 text-primary" />
            All Ledgers &amp; Management Reports
          </h1>
          <p className="text-xs text-muted-foreground">
            Generated from authoritative source transactions · Currency: {data?.currency || "BDT"} ·{" "}
            {data?.generatedAt ? `Generated: ${formatDate(data.generatedAt)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
          />
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
          />
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1" /> Print
          </Button>
        </div>
      </div>

      {/* Report Selector Tabs + Quick Links to Dedicated Module Ledgers */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            {REPORT_TYPES.map((rt) => (
              <Button
                key={rt.key}
                size="sm"
                variant={reportType === rt.key ? "default" : "outline"}
                onClick={() => setReportType(rt.key)}
              >
                {rt.label}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 pt-2 border-t border-border text-xs">
            <span className="text-muted-foreground py-1">Direct Module Reports:</span>
            <Link href="/dues" className="text-primary hover:underline py-1">Customer Market Due &amp; China RMB Ledger</Link>
            <span>·</span>
            <Link href="/accounts" className="text-primary hover:underline py-1">Account Statement</Link>
            <span>·</span>
            <Link href="/capital" className="text-primary hover:underline py-1">Loan &amp; Capital Ledger</Link>
            <span>·</span>
            <Link href="/expenses" className="text-primary hover:underline py-1">Office Expense Ledger</Link>
            <span>·</span>
            <Link href="/reconciliations" className="text-primary hover:underline py-1">Daily Stock Reconciliation</Link>
            <span>·</span>
            <Link href="/reports/profit-loss" className="text-primary hover:underline py-1">Daily Expense &amp; Profit (P&amp;L)</Link>
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <div className="py-12 text-center text-muted-foreground">Generating report...</div>
      ) : reportType === "CLIENT_TOP" && data ? (
        <Card>
          <CardHeader><CardTitle className="text-base">All Client Top Ledger</CardTitle></CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                  <th className="px-4 py-3 text-left">Customer</th>
                  <th className="px-4 py-3 text-left">Phone</th>
                  <th className="px-4 py-3 text-right">Total Billed</th>
                  <th className="px-4 py-3 text-right">Collected</th>
                  <th className="px-4 py-3 text-right">Market Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(data.rows || []).map((r: any) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-medium">
                      <Link href={`/customers/${r.id}`} className="text-primary hover:underline">{r.name}</Link>
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{r.phone}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatMoney(r.billed, "BDT")}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-success">{formatMoney(r.collected, "BDT")}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-danger">{formatMoney(r.due, "BDT")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : reportType === "SUPPLIER_TOP" && data ? (
        <Card>
          <CardHeader><CardTitle className="text-base">All Supplier Top Ledger (RMB &amp; BDT)</CardTitle></CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                  <th className="px-4 py-3 text-left">Supplier / Country</th>
                  <th className="px-4 py-3 text-right">Billed (Native)</th>
                  <th className="px-4 py-3 text-right">Paid (Native)</th>
                  <th className="px-4 py-3 text-right">Due (Native)</th>
                  <th className="px-4 py-3 text-right">Indicative BDT Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(data.rows || []).map((r: any) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-medium">
                      <Link href={`/suppliers/${r.id}`} className="text-primary hover:underline">{r.name}</Link>
                      <span className="text-xs text-muted-foreground ml-2">({r.country} · {r.currency})</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatMoney(r.billed, r.currency)}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-success">{formatMoney(r.paid, r.currency)}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-danger">{formatMoney(r.due, r.currency)}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatMoney(r.indicativeBdtDue, "BDT")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : reportType === "EMPLOYEE_TOP" && data ? (
        <Card>
          <CardHeader><CardTitle className="text-base">All Employee Top Ledger</CardTitle></CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                  <th className="px-4 py-3 text-left">Employee</th>
                  <th className="px-4 py-3 text-left">Designation</th>
                  <th className="px-4 py-3 text-right">Base Salary</th>
                  <th className="px-4 py-3 text-right">Pending Advances</th>
                  <th className="px-4 py-3 text-right">Total Paid</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(data.rows || []).map((r: any) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-medium">{r.name} ({r.code})</td>
                    <td className="px-4 py-2.5 text-muted-foreground">{r.designation}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatMoney(r.baseSalary, "BDT")}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-amber-500">{formatMoney(r.pendingAdvances, "BDT")}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-success">{formatMoney(r.totalPaid, "BDT")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : reportType === "RECEIPTS_PAYMENTS" && data ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Receipts &amp; Payments Report</CardTitle>
            <CardDescription>
              Total Receipts: {formatMoney(data.receiptsTotal, "BDT")} · Total Payments: {formatMoney(data.paymentsTotal, "BDT")} · Net Cash Flow: {formatMoney(data.netCashFlow, "BDT")}
            </CardDescription>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 uppercase text-muted-foreground">
                  <th className="px-4 py-2.5 text-left">Date / Ref</th>
                  <th className="px-4 py-2.5 text-left">Type / Party</th>
                  <th className="px-4 py-2.5 text-left">Account</th>
                  <th className="px-4 py-2.5 text-right">Original</th>
                  <th className="px-4 py-2.5 text-right">BDT Snapshot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(data.rows || []).map((r: any) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2">{formatDate(r.paymentDate)} · {r.reference || "—"}</td>
                    <td className="px-4 py-2">{r.type} · {r.customer?.name || r.supplier?.name || "—"}</td>
                    <td className="px-4 py-2">{r.cashAccount?.name || r.method}</td>
                    <td className="px-4 py-2 text-right font-mono">{formatMoney(r.amount, r.currency || "BDT")}</td>
                    <td className="px-4 py-2 text-right font-mono font-semibold">{formatMoney(r.bdtAmount ?? r.amount, "BDT")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : reportType === "REVENUE_BALANCE" && data?.statement ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Revenue &amp; Balance Statement</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl border border-border">
              <p className="text-xs text-muted-foreground uppercase">Recognized Revenue</p>
              <p className="text-xl font-bold font-mono mt-1">{formatMoney(data.statement.recognizedRevenue, "BDT")}</p>
            </div>
            <div className="p-4 rounded-xl border border-border">
              <p className="text-xs text-muted-foreground uppercase">Batch COGS</p>
              <p className="text-xl font-bold font-mono mt-1">{formatMoney(data.statement.cogs, "BDT")}</p>
            </div>
            <div className="p-4 rounded-xl border border-border">
              <p className="text-xs text-muted-foreground uppercase">Stock Valuation</p>
              <p className="text-xl font-bold font-mono mt-1 text-purple-500">{formatMoney(data.statement.stockValuation, "BDT")}</p>
            </div>
            <div className="p-4 rounded-xl border border-border">
              <p className="text-xs text-muted-foreground uppercase">Customer Receivables</p>
              <p className="text-xl font-bold font-mono mt-1 text-amber-500">{formatMoney(data.statement.receivables, "BDT")}</p>
            </div>
          </CardContent>
        </Card>
      ) : data ? (
        <Card>
          <CardHeader><CardTitle className="text-base">Stock &amp; Shipment Summary Report</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm">
              Total Batches Tracked: <strong>{data.batches?.length || 0}</strong> · Total Shipments:{" "}
              <strong>{data.shipments?.length || 0}</strong>
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" asChild><Link href="/batches">Open Batch Stock Report</Link></Button>
              <Button variant="outline" size="sm" asChild><Link href="/shipments">Open Shipment Tracking Report</Link></Button>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
