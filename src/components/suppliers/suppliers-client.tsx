"use client";

import * as React from "react";
import Link from "next/link";
import {
  Plus,
  Search,
  Truck,
  Eye,
  Edit2,
  Archive,
  RotateCcw,
  Globe,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, Avatar } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { toast } from "sonner";

interface SupplierRow {
  id: string;
  name: string;
  company?: string | null;
  phone?: string | null;
  email?: string | null;
  country: string;
  currency: string;
  openingBalance: number;
  isArchived: boolean;
  ordersCount: number;
  shipmentsCount: number;
  totalBilled: number;
  totalPaid: number;
  totalPaidBdtSnapshot: number;
  dueBalance: number;
  indicativeBdtDue: number;
}

export function SuppliersClient() {
  const [suppliers, setSuppliers] = React.useState<SupplierRow[]>([]);
  const [summary, setSummary] = React.useState({
    totalSuppliers: 0,
    chinaSuppliers: 0,
    totalDueRmb: 0,
    totalDueBdt: 0,
    indicativeTotalDueBdt: 0,
    currentRmbRate: 17,
  });
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState("");
  const [currencyFilter, setCurrencyFilter] = React.useState<"ALL" | "RMB" | "BDT">("ALL");
  const [statusFilter, setStatusFilter] = React.useState<"ACTIVE" | "ARCHIVED" | "ALL">("ACTIVE");

  const loadSuppliers = React.useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      params.set("currency", currencyFilter);
      params.set("status", statusFilter);

      const res = await fetch(`/api/suppliers?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load suppliers");
      setSuppliers(json.data || []);
      if (json.summary) setSummary(json.summary);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [search, currencyFilter, statusFilter]);

  React.useEffect(() => {
    const t = setTimeout(loadSuppliers, 200);
    return () => clearTimeout(t);
  }, [loadSuppliers]);

  const handleToggleArchive = async (s: SupplierRow) => {
    const nextArchived = !s.isArchived;
    if (!confirm(`${nextArchived ? "Archive" : "Restore"} supplier "${s.name}"?`)) return;
    try {
      const res = await fetch(`/api/suppliers/${s.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived: nextArchived }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update supplier");
      toast.success(nextArchived ? "Supplier archived" : "Supplier restored");
      loadSuppliers();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Truck className="w-6 h-6 text-primary" />
            Suppliers &amp; China RMB Ledger
          </h1>
          <p className="text-sm text-muted-foreground">
            Local (BDT) and China (RMB) suppliers, historical payment rates, and payable balances
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/dues?tab=suppliers">Supplier Due &amp; China Ledger</Link>
          </Button>
          <Button size="sm" asChild>
            <Link href="/suppliers/new">
              <Plus className="w-4 h-4 mr-1.5" />
              Add Supplier
            </Link>
          </Button>
        </div>
      </div>

      {/* Dual-currency summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-l-4 border-l-primary">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Suppliers</p>
            <p className="text-2xl font-bold mt-1">{summary.totalSuppliers}</p>
            <p className="text-xs text-muted-foreground mt-1">{summary.chinaSuppliers} China (RMB) accounts</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-purple-500">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">China Payable (RMB)</p>
            <p className="text-2xl font-bold font-mono text-purple-500 mt-1">
              {formatMoney(summary.totalDueRmb, "RMB")}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Indicative @ {summary.currentRmbRate}: {formatMoney(summary.totalDueRmb * summary.currentRmbRate, "BDT")}
            </p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-amber-500">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Local Payable (BDT)</p>
            <p className="text-2xl font-bold font-mono text-amber-500 mt-1">
              {formatMoney(summary.totalDueBdt, "BDT")}
            </p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-danger">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Combined Indicative Due</p>
            <p className="text-2xl font-bold font-mono text-danger mt-1">
              {formatMoney(summary.indicativeTotalDueBdt, "BDT")}
            </p>
            <p className="text-xs text-muted-foreground mt-1">Current rate: 1 RMB = {summary.currentRmbRate} BDT</p>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search supplier name, company, phone, country..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9 rounded-lg border border-input bg-background pl-9 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={currencyFilter}
              onChange={(e) => setCurrencyFilter(e.target.value as any)}
              className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="ALL">All Currencies</option>
              <option value="RMB">China / RMB Only</option>
              <option value="BDT">Local / BDT Only</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="ACTIVE">Active Suppliers</option>
              <option value="ARCHIVED">Archived</option>
              <option value="ALL">All</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase">Supplier</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase">Country / Currency</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase">Total Billed</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase">Paid (Historical BDT)</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase">Outstanding Due</th>
                <th className="px-4 py-3 text-center text-xs font-semibold text-muted-foreground uppercase">Status</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">Loading suppliers...</td>
                </tr>
              ) : suppliers.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={<Truck className="w-12 h-12" />}
                      title="No suppliers found"
                      action={
                        <Button size="sm" asChild>
                          <Link href="/suppliers/new">
                            <Plus className="w-4 h-4 mr-1" />
                            Add Supplier
                          </Link>
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                suppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={s.name} size="sm" />
                        <div>
                          <Link href={`/suppliers/${s.id}`} className="font-semibold text-foreground hover:text-primary">
                            {s.name}
                          </Link>
                          <p className="text-xs text-muted-foreground">
                            {[s.company, s.phone].filter(Boolean).join(" · ") || "—"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-muted-foreground" />
                        <span className="text-xs">{s.country}</span>
                        <Badge variant={s.currency === "RMB" ? "default" : "outline"} className="text-[10px]">
                          {s.currency}
                        </Badge>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{formatMoney(s.totalBilled, s.currency)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="font-mono text-success">{formatMoney(s.totalPaid, s.currency)}</div>
                      {s.currency === "RMB" && s.totalPaid > 0 && (
                        <div className="text-[11px] font-mono text-muted-foreground">
                          Booked: {formatMoney(s.totalPaidBdtSnapshot, "BDT")}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className={`font-mono font-bold ${s.dueBalance > 0 ? "text-danger" : "text-muted-foreground"}`}>
                        {formatMoney(s.dueBalance, s.currency)}
                      </div>
                      {s.currency === "RMB" && s.dueBalance > 0 && (
                        <div className="text-[11px] font-mono text-muted-foreground">
                          ≈ {formatMoney(s.indicativeBdtDue, "BDT")}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Badge variant={s.isArchived ? "muted" : "success"}>
                        {s.isArchived ? "Archived" : "Active"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" title="View Supplier Ledger" asChild>
                          <Link href={`/suppliers/${s.id}`}>
                            <Eye className="w-4 h-4" />
                          </Link>
                        </Button>
                        <Button variant="ghost" size="icon" title="Edit" asChild>
                          <Link href={`/suppliers/${s.id}/edit`}>
                            <Edit2 className="w-4 h-4" />
                          </Link>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title={s.isArchived ? "Restore" : "Archive"}
                          onClick={() => handleToggleArchive(s)}
                        >
                          {s.isArchived ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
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
    </div>
  );
}
