"use client";

import * as React from "react";
import { ClipboardCheck, CheckCircle2, XCircle, RefreshCw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatNumber } from "@/lib/utils";
import { toast } from "sonner";

export default function DailyStockReconciliationPage() {
  const [dateStr, setDateStr] = React.useState(new Date().toISOString().slice(0, 10));
  const [previewRows, setPreviewRows] = React.useState<any[]>([]);
  const [history, setHistory] = React.useState<any[]>([]);
  const [notes, setNotes] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [submitting, setSubmitting] = React.useState(false);

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      const [pRes, hRes] = await Promise.all([
        fetch(`/api/reconciliations?preview=true&date=${dateStr}`),
        fetch("/api/reconciliations"),
      ]);
      const [pJson, hJson] = await Promise.all([pRes.json(), hRes.json()]);
      setPreviewRows(
        (pJson.rows || []).map((r: any) => ({ ...r, physicalQty: String(r.expectedClosingQty), reason: "" }))
      );
      setHistory(hJson.data || []);
    } catch {
      toast.error("Failed to load stock reconciliation");
    } finally {
      setLoading(false);
    }
  }, [dateStr]);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/reconciliations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reconcileDate: dateStr,
          notes,
          items: previewRows.map((r) => ({
            productId: r.productId,
            openingQty: r.openingQty,
            receivedQty: r.receivedQty,
            soldQty: r.soldQty,
            returnedQty: r.returnedQty,
            adjustedQty: r.adjustedQty,
            expectedClosingQty: r.expectedClosingQty,
            physicalQty: Number(r.physicalQty) || 0,
            reason: r.reason,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to submit reconciliation");
      toast.success("Daily reconciliation submitted for approval (stock untouched until approved)");
      setNotes("");
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReview = async (id: string, action: "APPROVE" | "REJECT") => {
    try {
      const res = await fetch(`/api/reconciliations/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to process reconciliation");
      toast.success(
        action === "APPROVE"
          ? "Reconciliation approved & traceable adjustment posted!"
          : "Reconciliation rejected"
      );
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ClipboardCheck className="w-6 h-6 text-primary" />
            Daily Stock Reconciliation
          </h1>
          <p className="text-sm text-muted-foreground">
            Compare opening + received - sales +/- adjustments vs physical count; variances require approval before posting
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={dateStr}
            onChange={(e) => setDateStr(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          />
          <Button variant="outline" size="sm" onClick={loadData}>
            <RefreshCw className="w-4 h-4 mr-1" />
            Recalculate
          </Button>
        </div>
      </div>

      {/* Physical Count Form */}
      <form onSubmit={handleSubmit}>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">Reconciliation Sheet — {dateStr}</CardTitle>
              <CardDescription>
                Provide a reason whenever Physical Count differs from Expected Software Closing Stock.
              </CardDescription>
            </div>
            <Button type="submit" size="sm" disabled={submitting || loading || previewRows.length === 0}>
              {submitting ? "Submitting..." : "Submit Count for Approval"}
            </Button>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 uppercase text-muted-foreground">
                  <th className="px-3 py-2.5 text-left">Product</th>
                  <th className="px-3 py-2.5 text-right">Opening</th>
                  <th className="px-3 py-2.5 text-right">Received</th>
                  <th className="px-3 py-2.5 text-right">Sold</th>
                  <th className="px-3 py-2.5 text-right">Ret / Adj</th>
                  <th className="px-3 py-2.5 text-right">Expected</th>
                  <th className="px-3 py-2.5 text-right">Physical Count</th>
                  <th className="px-3 py-2.5 text-right">Diff</th>
                  <th className="px-3 py-2.5 text-left">Discrepancy Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {previewRows.map((r, idx) => {
                  const phys = Number(r.physicalQty) || 0;
                  const diff = phys - Number(r.expectedClosingQty);
                  return (
                    <tr key={r.productId}>
                      <td className="px-3 py-2 font-medium">
                        {r.productName} <span className="text-muted-foreground">({r.unit})</span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{formatNumber(r.openingQty, 2)}</td>
                      <td className="px-3 py-2 text-right font-mono text-success">+{formatNumber(r.receivedQty, 2)}</td>
                      <td className="px-3 py-2 text-right font-mono text-danger">-{formatNumber(r.soldQty, 2)}</td>
                      <td className="px-3 py-2 text-right font-mono">
                        {formatNumber(r.returnedQty + r.adjustedQty, 2)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold">
                        {formatNumber(r.expectedClosingQty, 2)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={r.physicalQty}
                          onChange={(e) =>
                            setPreviewRows((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, physicalQty: e.target.value } : row))
                            )
                          }
                          className="w-24 h-8 rounded border border-input bg-background px-2 text-right font-mono"
                        />
                      </td>
                      <td className={`px-3 py-2 text-right font-mono font-bold ${diff !== 0 ? "text-amber-500" : "text-muted-foreground"}`}>
                        {diff > 0 ? `+${diff.toFixed(2)}` : diff.toFixed(2)}
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          required={Math.abs(diff) > 0.0001}
                          placeholder={Math.abs(diff) > 0.0001 ? "Required reason..." : "Optional"}
                          value={r.reason}
                          onChange={(e) =>
                            setPreviewRows((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, reason: e.target.value } : row))
                            )
                          }
                          className="w-full h-8 rounded border border-input bg-background px-2 text-xs"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <CardContent className="p-4 border-t border-border">
            <input
              type="text"
              placeholder="Overall shift / reconciliation notes..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm"
            />
          </CardContent>
        </Card>
      </form>

      {/* Historical Reconciliations */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Reconciliation History &amp; Approvals</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                <th className="px-4 py-3 text-left">Reference</th>
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-right">Discrepancies</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-muted-foreground">No reconciliations logged yet.</td>
                </tr>
              ) : (
                history.map((h) => {
                  const discCount = (h.items || []).filter((i: any) => Number(i.varianceQty) !== 0).length;
                  return (
                    <tr key={h.id}>
                      <td className="px-4 py-3 font-mono font-semibold">{h.reference}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDate(h.reconcileDate)}</td>
                      <td className="px-4 py-3 text-right font-mono">{discCount} item(s)</td>
                      <td className="px-4 py-3 text-center">
                        <Badge
                          variant={
                            h.status === "APPROVED" ? "success" : h.status === "REJECTED" ? "danger" : "warning"
                          }
                        >
                          {h.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {h.status === "PENDING_APPROVAL" && (
                          <div className="flex justify-end gap-1">
                            <Button size="sm" onClick={() => handleReview(h.id, "APPROVE")}>
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Approve &amp; Post
                            </Button>
                            <Button size="sm" variant="outline" className="text-danger" onClick={() => handleReview(h.id, "REJECT")}>
                              <XCircle className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
