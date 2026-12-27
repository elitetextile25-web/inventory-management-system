"use client";

import * as React from "react";
import Link from "next/link";
import { Receipt, Users, Truck, Printer, Download } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { toast } from "sonner";

export default function DuesPage() {
  const [data, setData] = React.useState<any>(null);
  const [asOf, setAsOf] = React.useState(new Date().toISOString().slice(0, 10));
  const [tab, setTab] = React.useState<"customers" | "suppliers">("customers");
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    const paramTab = new URLSearchParams(window.location.search).get("tab");
    if (paramTab === "suppliers") setTab("suppliers");
  }, []);

  const loadDues = React.useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/dues?asOf=${asOf}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load dues");
      setData(json);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [asOf]);

  React.useEffect(() => {
    loadDues();
  }, [loadDues]);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Receipt className="w-6 h-6 text-primary" />
            Supplier &amp; Customer Due Management
          </h1>
          <p className="text-sm text-muted-foreground">
            Aging report &amp; China RMB Ledger calculated strictly from posted bills, invoices, and payments
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">As of:</span>
          <input
            type="date"
            value={asOf}
            onChange={(e) => setAsOf(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1" /> Print
          </Button>
        </div>
      </div>

      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Card className="border-l-4 border-l-danger">
              <CardContent className="p-4">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Customer Market Due (BDT)</p>
                <p className="text-2xl font-bold font-mono text-danger mt-1">
                  {formatMoney(data.totals.totalCustomerMarketDue, "BDT")}
                </p>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-purple-500">
              <CardContent className="p-4">
                <p className="text-xs font-semibold uppercase text-muted-foreground">China Supplier Due (RMB)</p>
                <p className="text-2xl font-bold font-mono text-purple-500 mt-1">
                  {formatMoney(data.totals.totalSupplierDueRmb, "RMB")}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Indicative @ {data.currentRmbRate}:{" "}
                  {formatMoney(data.totals.totalSupplierDueRmb * data.currentRmbRate, "BDT")}
                </p>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-amber-500">
              <CardContent className="p-4">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Local Supplier Due (BDT)</p>
                <p className="text-2xl font-bold font-mono text-amber-500 mt-1">
                  {formatMoney(data.totals.totalSupplierDueBdt, "BDT")}
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="flex gap-2">
            <Button variant={tab === "customers" ? "default" : "outline"} size="sm" onClick={() => setTab("customers")}>
              <Users className="w-4 h-4 mr-1.5" />
              Customer Market Due &amp; Aging ({data.customerDues.length})
            </Button>
            <Button variant={tab === "suppliers" ? "default" : "outline"} size="sm" onClick={() => setTab("suppliers")}>
              <Truck className="w-4 h-4 mr-1.5" />
              Supplier / China Ledger ({data.supplierDues.length})
            </Button>
          </div>

          {tab === "customers" ? (
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                      <th className="px-4 py-3 text-left">Customer</th>
                      <th className="px-4 py-3 text-right">0–30 Days</th>
                      <th className="px-4 py-3 text-right">31–60 Days</th>
                      <th className="px-4 py-3 text-right">61–90 Days</th>
                      <th className="px-4 py-3 text-right">90+ Days</th>
                      <th className="px-4 py-3 text-right">Total Due (BDT)</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.customerDues.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-muted-foreground">No customer dues as of {asOf}.</td>
                      </tr>
                    ) : (
                      data.customerDues.map((c: any) => (
                        <tr key={c.id} className="hover:bg-muted/20">
                          <td className="px-4 py-3">
                            <Link href={`/customers/${c.id}`} className="font-semibold text-primary hover:underline">
                              {c.name}
                            </Link>
                            <div className="text-xs text-muted-foreground">{c.phone || "—"}</div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono">{formatMoney(c.buckets.d0_30, "BDT")}</td>
                          <td className="px-4 py-3 text-right font-mono">{formatMoney(c.buckets.d31_60, "BDT")}</td>
                          <td className="px-4 py-3 text-right font-mono">{formatMoney(c.buckets.d61_90, "BDT")}</td>
                          <td className="px-4 py-3 text-right font-mono text-danger">{formatMoney(c.buckets.d90_plus, "BDT")}</td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-danger">
                            {formatMoney(c.due, "BDT")}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button size="sm" variant="outline" asChild>
                              <Link href={`/customers/${c.id}`}>Collect / Ledger</Link>
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : (
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                      <th className="px-4 py-3 text-left">Supplier / Country</th>
                      <th className="px-4 py-3 text-right">Paid (Native)</th>
                      <th className="px-4 py-3 text-right">Paid (Booked BDT)</th>
                      <th className="px-4 py-3 text-right">Due (Native)</th>
                      <th className="px-4 py-3 text-right">Indicative BDT Due</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.supplierDues.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-muted-foreground">No supplier balances.</td>
                      </tr>
                    ) : (
                      data.supplierDues.map((s: any) => (
                        <tr key={s.id} className="hover:bg-muted/20">
                          <td className="px-4 py-3">
                            <Link href={`/suppliers/${s.id}`} className="font-semibold text-primary hover:underline">
                              {s.name}
                            </Link>
                            <div className="text-xs text-muted-foreground">
                              {s.country} · <Badge variant="outline" className="text-[10px]">{s.currency}</Badge>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-success">
                            {formatMoney(s.totalPaidNative, s.currency)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-muted-foreground">
                            {formatMoney(s.totalPaidBdtSnapshot, "BDT")}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-danger">
                            {formatMoney(s.due, s.currency)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono">
                            {formatMoney(s.indicativeBdtDue, "BDT")}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button size="sm" variant="outline" asChild>
                              <Link href={`/suppliers/${s.id}`}>Pay / Ledger</Link>
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
