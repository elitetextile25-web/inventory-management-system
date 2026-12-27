"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, FileText, CheckCircle2, XCircle, ArrowRight, Printer, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { formatDate } from "@/lib/utils";
import { toast } from "sonner";

export default function MemosPage() {
  const [memos, setMemos] = React.useState<any[]>([]);
  const [customers, setCustomers] = React.useState<any[]>([]);
  const [products, setProducts] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [showCreate, setShowCreate] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [printMemo, setPrintMemo] = React.useState<any>(null);

  const [customerId, setCustomerId] = React.useState("");
  const [memoDate, setMemoDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [discountAmount, setDiscountAmount] = React.useState("0");
  const [notes, setNotes] = React.useState("");
  const [lines, setLines] = React.useState([{ productId: "", quantity: "1", unitPrice: "0" }]);

  const loadAll = React.useCallback(async () => {
    try {
      setLoading(true);
      const [mRes, cRes, pRes] = await Promise.all([
        fetch("/api/memos"),
        fetch("/api/customers"),
        fetch("/api/products"),
      ]);
      const [mJson, cJson, pJson] = await Promise.all([mRes.json(), cRes.json(), pRes.json()]);
      setMemos(mJson.data || []);
      setCustomers(cJson.data || []);
      setProducts(pJson.data || []);
    } catch {
      toast.error("Failed to load memos");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateMemo = async (status: "DRAFT" | "CONFIRMED") => {
    const validLines = lines
      .map((l) => {
        const prod = products.find((p) => p.id === l.productId);
        return prod
          ? {
              productId: prod.id,
              productName: prod.name,
              productSku: prod.sku,
              quantity: Number(l.quantity) || 0,
              unitPrice: Number(l.unitPrice) || 0,
              discountAmount: 0,
            }
          : null;
      })
      .filter((l): l is NonNullable<typeof l> => Boolean(l && l.quantity > 0));

    if (validLines.length === 0) {
      toast.error("Add at least one product line");
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch("/api/memos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: customerId || null,
          memoDate,
          status,
          discountAmount: Number(discountAmount) || 0,
          notes,
          items: validLines,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create memo");
      toast.success(`Memo ${json.data.memoNumber} saved as ${status} (no stock/revenue posted until converted to Invoice)`);
      setShowCreate(false);
      setLines([{ productId: "", quantity: "1", unitPrice: "0" }]);
      setNotes("");
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleMemoAction = async (id: string, action: "CONFIRM" | "CANCEL" | "CONVERT_TO_INVOICE") => {
    if (action === "CONVERT_TO_INVOICE" && !confirm("Convert this confirmed memo into a Sales Invoice? Stock will be deducted using FIFO batches.")) return;
    try {
      const res = await fetch(`/api/memos/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Action failed");
      if (action === "CONVERT_TO_INVOICE") {
        toast.success(`Converted to Sales Invoice ${json.data.invoiceNumber}!`);
      } else {
        toast.success(`Memo ${action.toLowerCase()}ed`);
      }
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const subtotal = lines.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0);
  const grandTotal = Math.max(0, subtotal - (Number(discountAmount) || 0));

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <FileText className="w-6 h-6 text-primary" />
            Memo Entry &amp; Invoice Conversion
          </h1>
          <p className="text-sm text-muted-foreground">
            Draft &amp; Confirmed Memos are quotations/reservations and do NOT affect stock, due, or revenue until converted to a Sales Invoice
          </p>
        </div>
        <Button size="sm" onClick={() => setShowCreate(true)}>
          <Plus className="w-4 h-4 mr-1.5" />
          New Memo
        </Button>
      </div>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                <th className="px-4 py-3 text-left">Memo # / Date</th>
                <th className="px-4 py-3 text-left">Customer</th>
                <th className="px-4 py-3 text-right">Items</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted-foreground">Loading memos...</td>
                </tr>
              ) : memos.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted-foreground">No memos created yet.</td>
                </tr>
              ) : (
                memos.map((m) => (
                  <tr key={m.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3">
                      <div className="font-mono font-semibold">{m.memoNumber}</div>
                      <div className="text-xs text-muted-foreground">{formatDate(m.memoDate)}</div>
                    </td>
                    <td className="px-4 py-3">{m.customer?.name || "Walk-in / Unassigned"}</td>
                    <td className="px-4 py-3 text-right font-mono">{m.items?.length || 0}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold">{formatMoney(m.grandTotal, "BDT")}</td>
                    <td className="px-4 py-3 text-center">
                      <Badge
                        variant={
                          m.status === "CONVERTED"
                            ? "success"
                            : m.status === "CONFIRMED"
                            ? "default"
                            : m.status === "CANCELLED"
                            ? "danger"
                            : "muted"
                        }
                      >
                        {m.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => setPrintMemo(m)}>
                          <Printer className="w-3.5 h-3.5 mr-1" />
                          Print
                        </Button>
                        {m.status === "DRAFT" && (
                          <Button size="sm" variant="outline" onClick={() => handleMemoAction(m.id, "CONFIRM")}>
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                            Confirm
                          </Button>
                        )}
                        {m.status === "CONFIRMED" && (
                          <Button size="sm" onClick={() => handleMemoAction(m.id, "CONVERT_TO_INVOICE")}>
                            <ArrowRight className="w-3.5 h-3.5 mr-1" />
                            Generate Invoice
                          </Button>
                        )}
                        {m.status === "CONVERTED" && m.convertedSaleId && (
                          <Button size="sm" variant="outline" asChild>
                            <Link href={`/sales/${m.convertedSaleId}`}>View Invoice</Link>
                          </Button>
                        )}
                        {(m.status === "DRAFT" || m.status === "CONFIRMED") && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-danger"
                            onClick={() => handleMemoAction(m.id, "CANCEL")}
                          >
                            <XCircle className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Create Memo Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4">
            <h3 className="text-lg font-bold">Create Sales Memo</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Customer</label>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">-- Select Customer --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Memo Date</label>
                <input
                  type="date"
                  value={memoDate}
                  onChange={(e) => setMemoDate(e.target.value)}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-xs font-semibold uppercase text-muted-foreground">Products</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setLines((l) => [...l, { productId: "", quantity: "1", unitPrice: "0" }])}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" /> Add Line
                </Button>
              </div>
              {lines.map((l, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={l.productId}
                    onChange={(e) => {
                      const prod = products.find((p) => p.id === e.target.value);
                      setLines((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                productId: e.target.value,
                                unitPrice: prod ? String(prod.finalSellingPrice ?? prod.sellingPrice) : row.unitPrice,
                              }
                            : row
                        )
                      );
                    }}
                    className="col-span-6 h-9 rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    <option value="">-- Product --</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder="Qty"
                    value={l.quantity}
                    onChange={(e) =>
                      setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))
                    }
                    className="col-span-2 h-9 rounded-lg border border-input bg-background px-2 text-xs text-right font-mono"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Price"
                    value={l.unitPrice}
                    onChange={(e) =>
                      setLines((prev) => prev.map((r, i) => (i === idx ? { ...r, unitPrice: e.target.value } : r)))
                    }
                    className="col-span-3 h-9 rounded-lg border border-input bg-background px-2 text-xs text-right font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => lines.length > 1 && setLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 text-danger flex justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border">
              <div>
                <label className="block text-xs font-semibold mb-1">Discount (BDT)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm font-mono"
                />
              </div>
              <div className="text-right pt-4">
                <p className="text-xs text-muted-foreground">Memo Grand Total</p>
                <p className="text-xl font-bold font-mono">{formatMoney(grandTotal, "BDT")}</p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button variant="outline" disabled={submitting} onClick={() => handleCreateMemo("DRAFT")}>
                Save Draft
              </Button>
              <Button disabled={submitting} onClick={() => handleCreateMemo("CONFIRMED")}>
                Save &amp; Confirm Memo
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Memo Preview */}
      {printMemo && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-xl p-6 space-y-4">
            <div className="flex justify-between items-center border-b border-border pb-3">
              <div>
                <h3 className="text-lg font-bold">MEMO — {printMemo.memoNumber}</h3>
                <p className="text-xs text-muted-foreground">
                  Date: {formatDate(printMemo.memoDate)} · Status: {printMemo.status}
                </p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => window.print()}>
                  <Printer className="w-4 h-4 mr-1" /> Print / PDF
                </Button>
                <Button size="sm" variant="outline" onClick={() => setPrintMemo(null)}>Close</Button>
              </div>
            </div>
            <p className="text-sm">
              <strong>Customer:</strong> {printMemo.customer?.name || "Walk-in"}
            </p>
            <table className="w-full text-xs border-y border-border">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 text-left">Product</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Unit Price</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {printMemo.items?.map((i: any) => (
                  <tr key={i.id}>
                    <td className="py-2">{i.productName}</td>
                    <td className="py-2 text-right font-mono">{i.quantity}</td>
                    <td className="py-2 text-right font-mono">{formatMoney(i.unitPrice, "BDT")}</td>
                    <td className="py-2 text-right font-mono font-semibold">{formatMoney(i.lineTotal, "BDT")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="text-right font-mono font-bold text-base">
              Grand Total: {formatMoney(printMemo.grandTotal, "BDT")}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
