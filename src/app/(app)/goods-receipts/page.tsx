"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, PackageCheck, CheckCircle2, XCircle, Clock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { formatDate, formatNumber } from "@/lib/utils";
import { toast } from "sonner";

export default function GoodsReceiptsPage() {
  const [receipts, setReceipts] = React.useState<any[]>([]);
  const [orders, setOrders] = React.useState<any[]>([]);
  const [shipments, setShipments] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [showModal, setShowModal] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const [selectedPoId, setSelectedPoId] = React.useState("");
  const [selectedShipmentId, setSelectedShipmentId] = React.useState("");
  const [receivedDate, setReceivedDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [submitForApproval, setSubmitForApproval] = React.useState(true);
  const [notes, setNotes] = React.useState("");
  const [qtys, setQtys] = React.useState<Record<string, string>>({});

  const loadAll = React.useCallback(async () => {
    try {
      setLoading(true);
      const [gRes, pRes, sRes] = await Promise.all([
        fetch("/api/goods-receipts"),
        fetch("/api/purchases"),
        fetch("/api/shipments"),
      ]);
      const [gJson, pJson, sJson] = await Promise.all([gRes.json(), pRes.json(), sRes.json()]);
      setReceipts(gJson.data || []);
      setOrders((pJson.data || []).filter((o: any) => !["DRAFT", "CANCELLED"].includes(o.status)));
      const shipList = sJson.data || [];
      setShipments(shipList);

      const urlShip = new URLSearchParams(window.location.search).get("shipmentId");
      if (urlShip) {
        const found = shipList.find((s: any) => s.id === urlShip);
        if (found) {
          setSelectedPoId(found.purchaseOrderId);
          setSelectedShipmentId(found.id);
          setShowModal(true);
        }
      }
    } catch {
      toast.error("Failed to load goods receipts");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const selectedPo = orders.find((o) => o.id === selectedPoId);
  const matchingShipments = shipments.filter((s) => s.purchaseOrderId === selectedPoId);
  const selectedShipment = matchingShipments.find((s) => s.id === selectedShipmentId);

  React.useEffect(() => {
    const map: Record<string, string> = {};
    if (selectedShipment) {
      for (const si of selectedShipment.items || []) {
        const rem = Math.max(0, Number(si.shippedQty) - Number(si.receivedQty || 0));
        if (rem > 0) map[si.productId] = String(rem);
      }
    } else if (selectedPo) {
      for (const pi of selectedPo.items || []) {
        const rem = Math.max(0, Number(pi.quantity) - Number(pi.receivedQty || 0));
        if (rem > 0) map[pi.productId] = String(rem);
      }
    }
    setQtys(map);
  }, [selectedPo, selectedShipment]);

  const handleCreateGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPo) {
      toast.error("Select a Purchase Order");
      return;
    }
    const items = (selectedPo.items || [])
      .map((pi: any) => ({
        purchaseItemId: pi.id,
        productId: pi.productId,
        quantity: Number(qtys[pi.productId] || 0),
      }))
      .filter((i: any) => i.quantity > 0);

    if (items.length === 0) {
      toast.error("Enter received quantity for at least one product");
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch("/api/goods-receipts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purchaseOrderId: selectedPo.id,
          shipmentId: selectedShipmentId || null,
          receivedDate,
          submitForApproval,
          notes,
          idempotencyKey: `grn-${selectedPo.id}-${Date.now()}`,
          items,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create GRN");
      toast.success(
        json.data.confirmed
          ? "Goods Receipt confirmed & batch stock updated!"
          : "Goods Receipt saved as Pending Approval (stock NOT added until confirmed)"
      );
      setShowModal(false);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAction = async (id: string, action: "CONFIRM" | "REJECT") => {
    try {
      const res = await fetch(`/api/goods-receipts/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `Failed to ${action.toLowerCase()} GRN`);
      toast.success(
        action === "CONFIRM"
          ? "Goods Receipt confirmed & inventory batch created!"
          : "Goods Receipt rejected (no stock added)"
      );
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <PackageCheck className="w-6 h-6 text-primary" />
            Goods Receiving (GRN) &amp; Confirmation
          </h1>
          <p className="text-sm text-muted-foreground">
            Only confirmed Goods Receipts add quantity to available warehouse stock and create batch/lot records
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/batches">View Batch Stock</Link>
          </Button>
          <Button size="sm" onClick={() => setShowModal(true)}>
            <Plus className="w-4 h-4 mr-1.5" />
            Receive Goods
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Goods Receipt Notes (GRN)</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                <th className="px-4 py-3 text-left">GRN # / Date</th>
                <th className="px-4 py-3 text-left">PO / Shipment</th>
                <th className="px-4 py-3 text-left">Supplier</th>
                <th className="px-4 py-3 text-right">Items / Qty</th>
                <th className="px-4 py-3 text-left">Batches Created</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted-foreground">Loading receipts...</td>
                </tr>
              ) : receipts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted-foreground">
                    No goods receipts recorded yet.
                  </td>
                </tr>
              ) : (
                receipts.map((r) => {
                  const totalQty = (r.items || []).reduce((s: number, i: any) => s + Number(i.quantity), 0);
                  return (
                    <tr key={r.id} className="hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold">{r.receiptNumber}</div>
                        <div className="text-xs text-muted-foreground">{formatDate(r.receivedDate)}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">PO: {r.purchaseOrder?.orderNumber}</div>
                        {r.shipment && (
                          <div className="text-xs text-muted-foreground">
                            {r.shipment.shipmentNumber} ({r.shipment.freightMode})
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">{r.purchaseOrder?.supplier?.name}</td>
                      <td className="px-4 py-3 text-right font-mono">
                        {r.items?.length} line(s) · {formatNumber(totalQty, 2)} units
                      </td>
                      <td className="px-4 py-3">
                        {r.batches?.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {r.batches.map((b: any) => (
                              <Badge key={b.id} variant="outline" className="text-[10px] font-mono">
                                {b.batchNumber} @ {formatMoney(b.landedUnitCost, "BDT")}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">Not posted yet</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Badge
                          variant={
                            r.status === "CONFIRMED"
                              ? "success"
                              : r.status === "REJECTED"
                              ? "danger"
                              : "warning"
                          }
                        >
                          {r.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {(r.status === "PENDING_APPROVAL" || r.status === "DRAFT") && (
                          <div className="flex justify-end gap-1">
                            <Button size="sm" onClick={() => handleAction(r.id, "CONFIRM")}>
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                              Confirm
                            </Button>
                            <Button size="sm" variant="outline" className="text-danger" onClick={() => handleAction(r.id, "REJECT")}>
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

      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4">
            <h3 className="text-lg font-bold">Receive Goods into Warehouse</h3>
            <form onSubmit={handleCreateGrn} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Purchase Order *</label>
                  <select
                    required
                    value={selectedPoId}
                    onChange={(e) => {
                      setSelectedPoId(e.target.value);
                      setSelectedShipmentId("");
                    }}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="">-- Select PO --</option>
                    {orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.orderNumber} — {o.supplier?.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Shipment (Optional / Uses Landed Cost)</label>
                  <select
                    value={selectedShipmentId}
                    onChange={(e) => setSelectedShipmentId(e.target.value)}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="">-- Direct from PO (No Shipment Costing) --</option>
                    {matchingShipments.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.shipmentNumber} ({s.freightMode})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Received Date</label>
                  <input
                    type="date"
                    value={receivedDate}
                    onChange={(e) => setReceivedDate(e.target.value)}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
                <div className="flex items-center gap-2 pt-5">
                  <input
                    type="checkbox"
                    id="submitApproval"
                    checked={submitForApproval}
                    onChange={(e) => setSubmitForApproval(e.target.checked)}
                  />
                  <label htmlFor="submitApproval" className="text-xs font-medium">
                    Require Confirmation Approval before adding to stock
                  </label>
                </div>
              </div>

              {selectedPo && (
                <div className="border border-border rounded-xl overflow-hidden">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-muted/40 border-b border-border text-muted-foreground uppercase">
                        <th className="px-3 py-2 text-left">Product</th>
                        <th className="px-3 py-2 text-right">Ordered</th>
                        <th className="px-3 py-2 text-right">Already Received</th>
                        <th className="px-3 py-2 text-right">Receive Now</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {selectedPo.items.map((pi: any) => {
                        const rem = Math.max(0, Number(pi.quantity) - Number(pi.receivedQty || 0));
                        return (
                          <tr key={pi.id}>
                            <td className="px-3 py-2 font-medium">{pi.productName}</td>
                            <td className="px-3 py-2 text-right font-mono">{pi.quantity}</td>
                            <td className="px-3 py-2 text-right font-mono">{pi.receivedQty || 0}</td>
                            <td className="px-3 py-2 text-right">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                max={rem}
                                value={qtys[pi.productId] ?? ""}
                                onChange={(e) => setQtys((m) => ({ ...m, [pi.productId]: e.target.value }))}
                                className="w-24 h-8 rounded border border-input bg-background px-2 text-right font-mono"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1">Receiving Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Saving..." : submitForApproval ? "Submit for Confirmation" : "Confirm & Post Stock"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
