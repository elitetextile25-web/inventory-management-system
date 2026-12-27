"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, Ship, Plane, PackageCheck, Clock, ArrowRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { formatDate, formatNumber } from "@/lib/utils";
import { toast } from "sonner";

export default function ShipmentsPage() {
  const [shipments, setShipments] = React.useState<any[]>([]);
  const [orders, setOrders] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [showCreate, setShowCreate] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const [selectedPoId, setSelectedPoId] = React.useState("");
  const [freightMode, setFreightMode] = React.useState<"SEA" | "AIR" | "LAND" | "LOCAL">("SEA");
  const [challanRef, setChallanRef] = React.useState("");
  const [expectedArrivalDate, setExpectedArrivalDate] = React.useState("");
  const [allocationBasis, setAllocationBasis] = React.useState<"VALUE" | "QUANTITY" | "WEIGHT">("VALUE");
  const [exchangeRate, setExchangeRate] = React.useState("");
  const [remarks, setRemarks] = React.useState("");
  const [itemQtys, setItemQtys] = React.useState<Record<string, string>>({});

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      const [sRes, pRes] = await Promise.all([
        fetch("/api/shipments"),
        fetch("/api/purchases"),
      ]);
      const [sJson, pJson] = await Promise.all([sRes.json(), pRes.json()]);
      if (!sRes.ok) throw new Error(sJson.error || "Failed to load shipments");
      setShipments(sJson.data || []);
      setOrders((pJson.data || []).filter((o: any) => o.status !== "DRAFT" && o.status !== "CANCELLED"));
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedPo = orders.find((o) => o.id === selectedPoId);

  React.useEffect(() => {
    if (selectedPo) {
      setExchangeRate(String(selectedPo.exchangeRate || 1));
      const initial: Record<string, string> = {};
      for (const item of selectedPo.items || []) {
        const unshipped = Math.max(0, Number(item.quantity) - Number(item.shippedQty || 0));
        if (unshipped > 0) initial[item.id] = String(unshipped);
      }
      setItemQtys(initial);
    }
  }, [selectedPo]);

  const handleCreateShipment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPo) {
      toast.error("Select a Purchase Order");
      return;
    }
    const items = Object.entries(itemQtys)
      .map(([purchaseItemId, qty]) => ({
        purchaseItemId,
        shippedQty: Number(qty) || 0,
      }))
      .filter((i) => i.shippedQty > 0);

    if (items.length === 0) {
      toast.error("Enter shipped quantity for at least one item");
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch("/api/shipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purchaseOrderId: selectedPo.id,
          freightMode,
          challanRef,
          expectedArrivalDate: expectedArrivalDate || null,
          allocationBasis,
          exchangeRate: Number(exchangeRate) || undefined,
          remarks,
          status: "IN_TRANSIT",
          items,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create shipment");
      toast.success(`Shipment ${json.data.shipmentNumber} recorded (In-Transit — not added to stock until GRN confirmation)`);
      setShowCreate(false);
      setSelectedPoId("");
      setChallanRef("");
      setRemarks("");
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusUpdate = async (id: string, status: string) => {
    try {
      const res = await fetch(`/api/shipments/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update status");
      toast.success("Shipment status updated");
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const totalShipped = shipments.reduce((s, sh) => s + Number(sh.shippedTotal || 0), 0);
  const totalInTransit = shipments.reduce((s, sh) => s + Number(sh.inTransitTotal || 0), 0);
  const totalReceived = shipments.reduce((s, sh) => s + Number(sh.receivedTotal || 0), 0);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Ship className="w-6 h-6 text-primary" />
            Import Orders &amp; Shipment Tracking
          </h1>
          <p className="text-sm text-muted-foreground">
            Track ordered vs supplier-shipped vs in-transit vs warehouse-received quantities separately
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/shipment-costing">Shipment Costing</Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href="/goods-receipts">Goods Receiving</Link>
          </Button>
          <Button size="sm" onClick={() => setShowCreate(true)}>
            <Plus className="w-4 h-4 mr-1.5" />
            Create Shipment
          </Button>
        </div>
      </div>

      {/* Stage KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border-l-4 border-l-blue-500">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Shipped by Suppliers</p>
            <p className="text-2xl font-bold mt-1">{formatNumber(totalShipped, 2)}</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-amber-500">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Currently In-Transit (Not In Stock)</p>
            <p className="text-2xl font-bold text-amber-500 mt-1">{formatNumber(totalInTransit, 2)}</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-success">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Confirmed Warehouse Received</p>
            <p className="text-2xl font-bold text-success mt-1">{formatNumber(totalReceived, 2)}</p>
          </CardContent>
        </Card>
      </div>

      {/* Shipments Table */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Active &amp; Historical Shipments</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                <th className="px-4 py-3 text-left">Shipment / Mode</th>
                <th className="px-4 py-3 text-left">PO &amp; Supplier</th>
                <th className="px-4 py-3 text-right">Shipped</th>
                <th className="px-4 py-3 text-right">In Transit</th>
                <th className="px-4 py-3 text-right">Received</th>
                <th className="px-4 py-3 text-right">Import Costs</th>
                <th className="px-4 py-3 text-left">ETA / Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-muted-foreground">Loading shipments...</td>
                </tr>
              ) : shipments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-muted-foreground">
                    No shipments recorded yet. Create a Purchase Order first, then dispatch a shipment here.
                  </td>
                </tr>
              ) : (
                shipments.map((s) => (
                  <tr key={s.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2 font-mono font-semibold">
                        {s.freightMode === "AIR" ? (
                          <Plane className="w-4 h-4 text-sky-500" />
                        ) : (
                          <Ship className="w-4 h-4 text-blue-500" />
                        )}
                        {s.shipmentNumber}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {s.freightMode} Freight {s.challanRef ? `· Challan: ${s.challanRef}` : ""}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{s.supplier?.name}</div>
                      <div className="text-xs text-muted-foreground">
                        PO: {s.purchaseOrder?.orderNumber} ({s.currency} @ {Number(s.exchangeRate).toFixed(2)})
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{formatNumber(s.shippedTotal, 2)}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-amber-500">
                      {formatNumber(s.inTransitTotal, 2)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-success">
                      {formatNumber(s.receivedTotal, 2)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      {formatMoney(s.totalCostBdt, "BDT")}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={s.status}
                        onChange={(e) => handleStatusUpdate(s.id, e.target.value)}
                        className="h-8 rounded border border-input bg-background px-2 text-xs"
                      >
                        <option value="PENDING">Pending</option>
                        <option value="SHIPPED_BY_SUPPLIER">Shipped by Supplier</option>
                        <option value="IN_TRANSIT">In Transit</option>
                        <option value="ARRIVED_AT_PORT">Arrived at Port</option>
                        <option value="CUSTOMS_CLEARED">Customs Cleared</option>
                        <option value="PARTIALLY_RECEIVED">Partially Received</option>
                        <option value="RECEIVED">Received</option>
                        <option value="CANCELLED">Cancelled</option>
                      </select>
                      {s.expectedArrivalDate && (
                        <p className="text-[11px] text-muted-foreground mt-1">
                          ETA: {formatDate(s.expectedArrivalDate)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="outline" size="sm" asChild>
                          <Link href={`/shipment-costing?shipmentId=${s.id}`}>Costs</Link>
                        </Button>
                        <Button size="sm" asChild>
                          <Link href={`/goods-receipts?shipmentId=${s.id}`}>Receive</Link>
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Create Shipment Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4">
            <h3 className="text-lg font-bold">Dispatch / Track Import Shipment</h3>
            <form onSubmit={handleCreateShipment} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Purchase Order *</label>
                  <select
                    required
                    value={selectedPoId}
                    onChange={(e) => setSelectedPoId(e.target.value)}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="">-- Select PO --</option>
                    {orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.orderNumber} — {o.supplier?.name} ({o.currency})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Freight Mode</label>
                  <select
                    value={freightMode}
                    onChange={(e) => setFreightMode(e.target.value as any)}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="SEA">Sea / Ship Freight</option>
                    <option value="AIR">Air / Plane Freight</option>
                    <option value="LAND">Land Freight</option>
                    <option value="LOCAL">Local Delivery</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Challan / B/L / AWB Reference</label>
                  <input
                    type="text"
                    value={challanRef}
                    onChange={(e) => setChallanRef(e.target.value)}
                    placeholder="Bill of Lading or Air Waybill #"
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Expected Arrival Date</label>
                  <input
                    type="date"
                    value={expectedArrivalDate}
                    onChange={(e) => setExpectedArrivalDate(e.target.value)}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Cost Allocation Basis</label>
                  <select
                    value={allocationBasis}
                    onChange={(e) => setAllocationBasis(e.target.value as any)}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="VALUE">By Product Value (BDT)</option>
                    <option value="QUANTITY">By Quantity</option>
                    <option value="WEIGHT">By Weight</option>
                  </select>
                </div>
                {selectedPo?.currency === "RMB" && (
                  <div>
                    <label className="block text-xs font-semibold mb-1">Shipment Rate (1 RMB = ? BDT)</label>
                    <input
                      type="number"
                      step="0.0001"
                      value={exchangeRate}
                      onChange={(e) => setExchangeRate(e.target.value)}
                      className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm font-mono"
                    />
                  </div>
                )}
              </div>

              {selectedPo && (
                <div className="border border-border rounded-xl overflow-hidden">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-muted/40 border-b border-border text-muted-foreground uppercase">
                        <th className="px-3 py-2 text-left">Product</th>
                        <th className="px-3 py-2 text-right">Ordered</th>
                        <th className="px-3 py-2 text-right">Already Shipped</th>
                        <th className="px-3 py-2 text-right">Ship Now</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {selectedPo.items.map((item: any) => {
                        const rem = Math.max(0, Number(item.quantity) - Number(item.shippedQty || 0));
                        return (
                          <tr key={item.id}>
                            <td className="px-3 py-2 font-medium">{item.productName}</td>
                            <td className="px-3 py-2 text-right font-mono">{item.quantity}</td>
                            <td className="px-3 py-2 text-right font-mono">{item.shippedQty || 0}</td>
                            <td className="px-3 py-2 text-right">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                max={rem}
                                value={itemQtys[item.id] ?? ""}
                                onChange={(e) => setItemQtys((m) => ({ ...m, [item.id]: e.target.value }))}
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
                <label className="block text-xs font-semibold mb-1">Remarks</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Creating..." : "Create Shipment"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
