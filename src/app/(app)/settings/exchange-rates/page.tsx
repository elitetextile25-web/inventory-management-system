"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw, Save, ShieldAlert } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/utils";
import { toast } from "sonner";

export default function ExchangeRatesAndRulesPage() {
  const [defaultRate, setDefaultRate] = React.useState("17.00");
  const [history, setHistory] = React.useState<any[]>([]);
  const [notes, setNotes] = React.useState("");
  const [rules, setRules] = React.useState({
    timezone: "Asia/Dhaka",
    allowNegativeStock: false,
    requireGrnApproval: true,
    requireAdjustmentApproval: true,
    defaultCostAllocationBasis: "VALUE",
    defaultBatchPolicy: "FIFO",
  });
  const [saving, setSaving] = React.useState(false);

  const loadAll = React.useCallback(async () => {
    try {
      const [rRes, oRes] = await Promise.all([
        fetch("/api/settings/exchange-rates"),
        fetch("/api/settings/organization"),
      ]);
      if (rRes.ok) {
        const rJson = await rRes.json();
        setDefaultRate(String(rJson.defaultRmbToBdt || 17));
        setHistory(rJson.history || []);
      }
      if (oRes.ok) {
        const oJson = await oRes.json();
        setRules({
          timezone: oJson.timezone || "Asia/Dhaka",
          allowNegativeStock: Boolean(oJson.allowNegativeStock),
          requireGrnApproval: oJson.requireGrnApproval ?? true,
          requireAdjustmentApproval: oJson.requireAdjustmentApproval ?? true,
          defaultCostAllocationBasis: oJson.defaultCostAllocationBasis || "VALUE",
          defaultBatchPolicy: oJson.defaultBatchPolicy || "FIFO",
        });
      }
    } catch {
      toast.error("Failed to load currency & rule settings");
    }
  }, []);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const res = await fetch("/api/settings/exchange-rates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromCurrency: "RMB",
          toCurrency: "BDT",
          rate: Number(defaultRate),
          isDefault: true,
          notes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update rate");
      toast.success("Default RMB → BDT rate updated (historical transactions stay locked to their original rates)");
      setNotes("");
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const res = await fetch("/api/settings/organization", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rules),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save business rules");
      toast.success("Inventory, approval & timezone settings saved");
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto animate-fade-in">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href="/settings"><ArrowLeft className="w-4 h-4" /></Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold">RMB / BDT Exchange Rates &amp; Accounting Rules</h1>
          <p className="text-sm text-muted-foreground">
            Changing the default exchange rate never alters historical purchases, batches, or supplier payments
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Default RMB → BDT Exchange Rate</CardTitle>
            <CardDescription>Used as the default rate for new China orders and indicative due calculations.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveRate} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">1 RMB equals (BDT) *</label>
                <input
                  type="number"
                  step="0.0001"
                  min="0.01"
                  required
                  value={defaultRate}
                  onChange={(e) => setDefaultRate(e.target.value)}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Rate Change Note</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Market TT rate update"
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <Button type="submit" disabled={saving}>
                <RefreshCw className="w-4 h-4 mr-1.5" /> Update Default Rate
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Inventory, Approval &amp; Batch Rules</CardTitle>
            <CardDescription>Enforced server-side across sales, receiving, and costing.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveRules} className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-semibold mb-1">Business Timezone</label>
                <input
                  type="text"
                  value={rules.timezone}
                  onChange={(e) => setRules((r) => ({ ...r, timezone: e.target.value }))}
                  className="w-full h-9 rounded-lg border border-input bg-background px-3 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Default Batch Policy</label>
                  <select
                    value={rules.defaultBatchPolicy}
                    onChange={(e) => setRules((r) => ({ ...r, defaultBatchPolicy: e.target.value }))}
                    className="w-full h-9 rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    <option value="FIFO">FIFO (First-In First-Out)</option>
                    <option value="LIFO">LIFO (Last-In First-Out)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Default Cost Basis</label>
                  <select
                    value={rules.defaultCostAllocationBasis}
                    onChange={(e) => setRules((r) => ({ ...r, defaultCostAllocationBasis: e.target.value }))}
                    className="w-full h-9 rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    <option value="VALUE">By Product Value</option>
                    <option value="QUANTITY">By Quantity</option>
                    <option value="WEIGHT">By Weight</option>
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={rules.requireGrnApproval}
                  onChange={(e) => setRules((r) => ({ ...r, requireGrnApproval: e.target.checked }))}
                />
                Require GRN approval before adding received stock to available inventory
              </label>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={rules.allowNegativeStock}
                  onChange={(e) => setRules((r) => ({ ...r, allowNegativeStock: e.target.checked }))}
                />
                Allow negative stock sales (Owner override — default OFF)
              </label>
              <Button type="submit" disabled={saving}>
                <Save className="w-4 h-4 mr-1.5" /> Save Business Rules
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Exchange Rate Change History</CardTitle></CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40 uppercase text-muted-foreground">
                <th className="px-4 py-2.5 text-left">Effective Date</th>
                <th className="px-4 py-2.5 text-left">Pair</th>
                <th className="px-4 py-2.5 text-right">Rate</th>
                <th className="px-4 py-2.5 text-left">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {history.length === 0 ? (
                <tr><td colSpan={4} className="py-6 text-center text-muted-foreground">Using default 17.00 BDT/RMB</td></tr>
              ) : (
                history.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-2">{formatDate(h.effectiveDate)}</td>
                    <td className="px-4 py-2 font-mono">{h.fromCurrency} → {h.toCurrency}</td>
                    <td className="px-4 py-2 text-right font-mono font-bold">{Number(h.rate).toFixed(4)}</td>
                    <td className="px-4 py-2 text-muted-foreground">{h.notes || "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
