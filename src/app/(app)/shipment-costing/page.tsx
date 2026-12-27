"use client";

import * as React from "react";
import Link from "next/link";
import { Ship, Plane, Plus, Calculator, ArrowRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { formatNumber } from "@/lib/utils";
import { toast } from "sonner";

export default function ShipmentCostingPage() {
  const [shipments, setShipments] = React.useState<any[]>([]);
  const [selectedId, setSelectedId] = React.useState<string>("");
  const [detail, setDetail] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(true);
  const [submitting, setSubmitting] = React.useState(false);

  const [costType, setCostType] = React.useState("SEA_FREIGHT");
  const [description, setDescription] = React.useState("");
  const [currency, setCurrency] = React.useState<"BDT" | "RMB">("BDT");
  const [exchangeRate, setExchangeRate] = React.useState("1");
  const [amount, setAmount] = React.useState("");
  const [allocationBasis, setAllocationBasis] = React.useState<"VALUE" | "QUANTITY" | "WEIGHT">("VALUE");

  const loadShipments = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/shipments");
      const json = await res.json();
      const list = json.data || [];
      setShipments(list);
      const urlParam = new URLSearchParams(window.location.search).get("shipmentId");
      if (urlParam) setSelectedId(urlParam);
      else if (list.length > 0 && !selectedId) setSelectedId(list[0].id);
    } catch {
      toast.error("Failed to load shipments");
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  const loadDetail = React.useCallback(async (id: string) => {
    if (!id) return;
    try {
      const res = await fetch(`/api/shipments/${id}`);
      const json = await res.json();
      if (res.ok) {
        setDetail(json.data);
        setAllocationBasis(json.data.allocationBasis || "VALUE");
        setCostType(json.data.freightMode === "AIR" ? "AIR_FREIGHT" : "SEA_FREIGHT");
      }
    } catch {}
  }, []);

  React.useEffect(() => {
    loadShipments();
  }, [loadShipments]);

  React.useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const handleAddCost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !Number(amount)) return;
    try {
      setSubmitting(true);
      const res = await fetch(`/api/shipments/${selectedId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          costType,
          description,
          currency,
          exchangeRate: currency === "RMB" ? Number(exchangeRate) : 1,
          amount: Number(amount),
          allocationBasis,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to add cost");
      toast.success("Cost added & landed costs recalculated");
      setAmount("");
      setDescription("");
      loadDetail(selectedId);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReallocateBasis = async (basis: "VALUE" | "QUANTITY" | "WEIGHT") => {
    setAllocationBasis(basis);
    if (!selectedId) return;
    try {
      const res = await fetch(`/api/shipments/${selectedId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allocationBasis: basis }),
      });
      if (!res.ok) throw new Error("Failed to reallocate");
      toast.success(`Reallocated using ${basis} basis`);
      loadDetail(selectedId);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const productNameMap = new Map<string, string>();
  if (detail?.items) {
    for (const item of detail.items) {
      productNameMap.set(item.productId, item.product?.name || item.productId);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Calculator className="w-6 h-6 text-primary" />
            Shipment Costing (Sea / Ship &amp; Air / Plane)
          </h1>
          <p className="text-sm text-muted-foreground">
            Allocate freight, customs, and clearance charges to calculate exact batch landed cost in BDT
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/shipments">All Shipments</Link>
          </Button>
          {detail && (
            <Button size="sm" asChild>
              <Link href={`/goods-receipts?shipmentId=${detail.id}`}>
                Proceed to Goods Receiving <ArrowRight className="w-4 h-4 ml-1" />
              </Link>
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row gap-4 items-center justify-between">
          <div className="w-full sm:w-96">
            <label className="block text-xs font-semibold mb-1">Select Shipment</label>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
            >
              {shipments.length === 0 && <option value="">No shipments found</option>}
              {shipments.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shipmentNumber} ({s.freightMode}) — {s.supplier?.name}
                </option>
              ))}
            </select>
          </div>
          <div className="w-full sm:w-72">
            <label className="block text-xs font-semibold mb-1">Allocation Basis</label>
            <select
              value={allocationBasis}
              onChange={(e) => handleReallocateBasis(e.target.value as any)}
              disabled={!detail || detail?.batches?.length > 0}
              className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="VALUE">Product Purchase Value (BDT)</option>
              <option value="QUANTITY">Unit Quantity</option>
              <option value="WEIGHT">Product Weight</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {detail && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Add Cost Form */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                {detail.freightMode === "AIR" ? (
                  <Plane className="w-4 h-4 text-sky-500" />
                ) : (
                  <Ship className="w-4 h-4 text-blue-500" />
                )}
                Add Import Cost Line
              </CardTitle>
              <CardDescription>
                Formula: Landed Cost = BDT Purchase + Freight + Customs + Other
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddCost} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Cost Component</label>
                  <select
                    value={costType}
                    onChange={(e) => setCostType(e.target.value)}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="SEA_FREIGHT">Sea / Ship Freight</option>
                    <option value="AIR_FREIGHT">Air / Plane Freight</option>
                    <option value="CUSTOMS_DUTY">Customs Duty</option>
                    <option value="CLEARANCE_FEE">C&amp;F / Clearance Fee</option>
                    <option value="PORT_HANDLING">Port Handling</option>
                    <option value="TRANSPORT">Local Port-to-Warehouse Transport</option>
                    <option value="OTHER">Other Import Cost</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Currency</label>
                    <select
                      value={currency}
                      onChange={(e) => {
                        const c = e.target.value as "BDT" | "RMB";
                        setCurrency(c);
                        setExchangeRate(c === "RMB" ? String(detail.exchangeRate || 17) : "1");
                      }}
                      className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                    >
                      <option value="BDT">BDT</option>
                      <option value="RMB">RMB</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Amount *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm font-mono"
                    />
                  </div>
                </div>
                {currency === "RMB" && (
                  <div>
                    <label className="block text-xs font-semibold mb-1">Exchange Rate (RMB to BDT)</label>
                    <input
                      type="number"
                      step="0.0001"
                      value={exchangeRate}
                      onChange={(e) => setExchangeRate(e.target.value)}
                      className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm font-mono"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold mb-1">Description / Voucher #</label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Freight forwarder bill #"
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
                <Button type="submit" className="w-full" disabled={submitting || detail.batches?.length > 0}>
                  <Plus className="w-4 h-4 mr-1" />
                  {submitting ? "Allocating..." : "Add Cost & Recalculate"}
                </Button>
                {detail.batches?.length > 0 && (
                  <p className="text-xs text-amber-500">
                    Shipment batches already confirmed; cost lines are locked for audit integrity.
                  </p>
                )}
              </form>

              <div className="mt-5 pt-4 border-t border-border space-y-2">
                <p className="text-xs font-semibold uppercase text-muted-foreground">Recorded Cost Lines</p>
                {detail.costs.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No extra freight/customs costs added yet.</p>
                ) : (
                  detail.costs.map((c: any) => (
                    <div key={c.id} className="flex justify-between text-xs py-1 border-b border-border/50">
                      <div>
                        <span className="font-medium">{c.costType.replace(/_/g, " ")}</span>
                        {c.description && <p className="text-[11px] text-muted-foreground">{c.description}</p>}
                      </div>
                      <span className="font-mono font-semibold">{formatMoney(c.bdtAmount, "BDT")}</span>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>

          {/* Landed Cost Breakdown Table */}
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">
                Product Landed Cost Breakdown ({detail.allocationBasis} Basis)
              </CardTitle>
              <CardDescription>
                Rounding remainders are reconciled automatically so allocated totals equal source costs.
              </CardDescription>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/40 uppercase text-muted-foreground">
                    <th className="px-4 py-3 text-left">Product</th>
                    <th className="px-4 py-3 text-right">Qty</th>
                    <th className="px-4 py-3 text-right">Purchase (BDT/u)</th>
                    <th className="px-4 py-3 text-right">Freight Total</th>
                    <th className="px-4 py-3 text-right">Customs Total</th>
                    <th className="px-4 py-3 text-right">Other Total</th>
                    <th className="px-4 py-3 text-right">Landed Cost / Unit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {detail.costAllocations.length === 0 ? (
                    detail.items.map((item: any) => (
                      <tr key={item.id}>
                        <td className="px-4 py-3 font-medium">{item.product?.name}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatNumber(item.shippedQty, 2)}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatMoney(item.bdtUnitCost, "BDT")}</td>
                        <td className="px-4 py-3 text-right font-mono">0.00</td>
                        <td className="px-4 py-3 text-right font-mono">0.00</td>
                        <td className="px-4 py-3 text-right font-mono">0.00</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-primary">
                          {formatMoney(item.bdtUnitCost, "BDT")}
                        </td>
                      </tr>
                    ))
                  ) : (
                    detail.costAllocations.map((a: any) => (
                      <tr key={a.id} className="hover:bg-muted/20">
                        <td className="px-4 py-3 font-medium">{productNameMap.get(a.productId) || a.productId}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatNumber(a.allocatedQty, 2)}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatMoney(a.bdtPurchaseUnitCost, "BDT")}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatMoney(a.allocatedFreightBdt, "BDT")}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatMoney(a.allocatedCustomsBdt, "BDT")}</td>
                        <td className="px-4 py-3 text-right font-mono">{formatMoney(a.allocatedOtherBdt, "BDT")}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-primary">
                          {formatMoney(a.landedUnitCost, "BDT")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
