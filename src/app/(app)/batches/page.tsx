"use client";

import * as React from "react";
import { Layers, Search } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/currency";
import { formatDate, formatNumber } from "@/lib/utils";
import { toast } from "sonner";

export default function BatchesPage() {
  const [batches, setBatches] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [inStockOnly, setInStockOnly] = React.useState(false);
  const [search, setSearch] = React.useState("");

  const loadBatches = React.useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/batches?inStockOnly=${inStockOnly}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load batches");
      setBatches(json.data || []);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [inStockOnly]);

  React.useEffect(() => {
    loadBatches();
  }, [loadBatches]);

  const filtered = batches.filter((b) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      b.batchNumber?.toLowerCase().includes(q) ||
      b.product?.name?.toLowerCase().includes(q) ||
      b.product?.sku?.toLowerCase().includes(q) ||
      b.supplier?.name?.toLowerCase().includes(q) ||
      b.shipment?.shipmentNumber?.toLowerCase().includes(q)
    );
  });

  const totalRemainingUnits = filtered.reduce((s, b) => s + Number(b.qtyRemaining), 0);
  const totalStockValueBdt = filtered.reduce((s, b) => s + Number(b.remainingValueBdt), 0);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Layers className="w-6 h-6 text-primary" />
            Batch / Lot-Wise Stock &amp; Landed Costs
          </h1>
          <p className="text-sm text-muted-foreground">
            Every received batch retains its PO, shipment, exchange rate snapshot, and FIFO landed cost
          </p>
        </div>
        <Button
          variant={inStockOnly ? "default" : "outline"}
          size="sm"
          onClick={() => setInStockOnly((v) => !v)}
        >
          {inStockOnly ? "Showing Available Lots Only" : "Show Available Lots Only"}
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border-l-4 border-l-primary">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Total Lots / Batches</p>
            <p className="text-2xl font-bold mt-1">{filtered.length}</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-blue-500">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Remaining Units</p>
            <p className="text-2xl font-bold font-mono mt-1">{formatNumber(totalRemainingUnits, 2)}</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-success">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Total Landed Stock Value</p>
            <p className="text-2xl font-bold font-mono text-success mt-1">{formatMoney(totalStockValueBdt, "BDT")}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search batch #, product, SKU, supplier, shipment..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9 rounded-lg border border-input bg-background pl-9 pr-4 text-sm"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40 uppercase text-muted-foreground">
                <th className="px-4 py-3 text-left">Batch # / Date</th>
                <th className="px-4 py-3 text-left">Product</th>
                <th className="px-4 py-3 text-left">Source (PO / Shipment)</th>
                <th className="px-4 py-3 text-right">Purchase / Rate</th>
                <th className="px-4 py-3 text-right">Import Costs / Unit</th>
                <th className="px-4 py-3 text-right">Landed Cost</th>
                <th className="px-4 py-3 text-right">Rec / Sold / Rem</th>
                <th className="px-4 py-3 text-right">Batch Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-muted-foreground">Loading batches...</td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-muted-foreground">
                    No inventory batches found. Confirm a Goods Receipt to generate batch lots.
                  </td>
                </tr>
              ) : (
                filtered.map((b) => {
                  const extraCost = b.allocatedFreight + b.allocatedCustoms + b.allocatedOther;
                  return (
                    <tr key={b.id} className="hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <div className="font-mono font-bold text-primary">{b.batchNumber}</div>
                        <div className="text-muted-foreground">{formatDate(b.receivedDate)}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold">{b.product?.name}</div>
                        <div className="text-muted-foreground font-mono">{b.product?.sku}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div>{b.supplier?.name || "—"}</div>
                        <div className="text-muted-foreground">
                          {b.purchaseOrder?.orderNumber || "—"} {b.shipment ? `· ${b.shipment.shipmentNumber} (${b.shipment.freightMode})` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        <div>{formatMoney(b.purchaseUnitCost, b.currency)}</div>
                        <div className="text-muted-foreground">Rate: {b.exchangeRate.toFixed(4)}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        +{formatMoney(extraCost, "BDT")}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold">
                        {formatMoney(b.landedUnitCost, "BDT")}
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        <span>{formatNumber(b.qtyReceived, 1)}</span> /{" "}
                        <span className="text-amber-500">{formatNumber(b.qtySold, 1)}</span> /{" "}
                        <span className="font-bold text-success">{formatNumber(b.qtyRemaining, 1)}</span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold">
                        {formatMoney(b.remainingValueBdt, "BDT")}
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
