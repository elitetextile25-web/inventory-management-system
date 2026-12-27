"use client";

import * as React from "react";
import Link from "next/link";
import {
  Plus,
  Search,
  Users,
  Eye,
  Edit2,
  Archive,
  RotateCcw,
  FileText,
  Printer,
  Download,
  AlertCircle,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, Avatar } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { toast } from "sonner";

interface CustomerRow {
  id: string;
  name: string;
  company?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  creditLimit: number;
  paymentTerms: number;
  openingBalance: number;
  isActive: boolean;
  isArchived: boolean;
  salesCount: number;
  totalSales: number;
  totalCollected: number;
  outstandingDue: number;
}

export function CustomersClient() {
  const [customers, setCustomers] = React.useState<CustomerRow[]>([]);
  const [summary, setSummary] = React.useState({
    totalCustomers: 0,
    customersWithDue: 0,
    totalMarketDue: 0,
  });
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<"ACTIVE" | "ARCHIVED" | "ALL">("ACTIVE");
  const [dueOnly, setDueOnly] = React.useState(false);
  const [showMarketDueModal, setShowMarketDueModal] = React.useState(false);

  const loadCustomers = React.useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      params.set("status", statusFilter);
      if (dueOnly) params.set("dueOnly", "true");

      const res = await fetch(`/api/customers?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load customers");
      setCustomers(json.data || []);
      setSummary(json.summary || { totalCustomers: 0, customersWithDue: 0, totalMarketDue: 0 });
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, dueOnly]);

  React.useEffect(() => {
    const t = setTimeout(loadCustomers, 200);
    return () => clearTimeout(t);
  }, [loadCustomers]);

  const handleToggleArchive = async (c: CustomerRow) => {
    const nextArchived = !c.isArchived;
    if (!confirm(`${nextArchived ? "Archive" : "Restore"} customer "${c.name}"?`)) return;
    try {
      const res = await fetch(`/api/customers/${c.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived: nextArchived }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update customer");
      toast.success(nextArchived ? "Customer archived" : "Customer restored");
      loadCustomers();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const marketDueRows = customers
    .filter((c) => c.outstandingDue > 0)
    .sort((a, b) => b.outstandingDue - a.outstandingDue);

  const exportMarketDueCsv = () => {
    const rows = [
      ["Customer Name", "Company", "Phone", "Total Sales (BDT)", "Collected (BDT)", "Outstanding Market Due (BDT)"],
      ...marketDueRows.map((c) => [
        c.name,
        c.company || "",
        c.phone || "",
        c.totalSales.toFixed(2),
        c.totalCollected.toFixed(2),
        c.outstandingDue.toFixed(2),
      ]),
      ["TOTAL", "", "", "", "", summary.totalMarketDue.toFixed(2)],
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `market-due-summary-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Users className="w-6 h-6 text-primary" />
            Clients &amp; Customers
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage clients, customer ledgers, receipts, and market receivables
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowMarketDueModal(true)}>
            <FileText className="w-4 h-4 mr-1.5 text-amber-500" />
            Market Due Summary
          </Button>
          <Button size="sm" asChild>
            <Link href="/customers/new">
              <Plus className="w-4 h-4 mr-1.5" />
              Add Customer
            </Link>
          </Button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border-l-4 border-l-primary">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Active Customers</p>
            <p className="text-2xl font-bold mt-1">{summary.totalCustomers}</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-amber-500">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Customers With Due</p>
            <p className="text-2xl font-bold text-amber-500 mt-1">{summary.customersWithDue}</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-danger">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Total Market Due</p>
            <p className="text-2xl font-bold text-danger mt-1">{formatMoney(summary.totalMarketDue, "BDT")}</p>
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
              placeholder="Search customer name, company, phone, email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9 rounded-lg border border-input bg-background pl-9 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
            >
              <option value="ACTIVE">Active Clients</option>
              <option value="ARCHIVED">Archived Clients</option>
              <option value="ALL">All Clients</option>
            </select>
            <Button
              variant={dueOnly ? "default" : "outline"}
              size="sm"
              onClick={() => setDueOnly((v) => !v)}
            >
              <AlertCircle className="w-4 h-4 mr-1.5" />
              Market Due Only
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase">Customer</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase">Contact</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase">Total Billed</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase">Collected</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase">Market Due</th>
                <th className="px-4 py-3 text-center text-xs font-semibold text-muted-foreground uppercase">Status</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-muted-foreground uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    Loading clients...
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={<Users className="w-12 h-12" />}
                      title="No customers found"
                      action={
                        <Button size="sm" asChild>
                          <Link href="/customers/new">
                            <Plus className="w-4 h-4 mr-1" />
                            Add Customer
                          </Link>
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={c.name} size="sm" />
                        <div>
                          <Link href={`/customers/${c.id}`} className="font-semibold text-foreground hover:text-primary">
                            {c.name}
                          </Link>
                          {c.company && <p className="text-xs text-muted-foreground">{c.company}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      <div>{c.phone || "—"}</div>
                      {c.email && <div>{c.email}</div>}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{formatMoney(c.totalSales, "BDT")}</td>
                    <td className="px-4 py-3 text-right font-mono text-success">{formatMoney(c.totalCollected, "BDT")}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold">
                      <span className={c.outstandingDue > 0 ? "text-danger" : "text-muted-foreground"}>
                        {formatMoney(c.outstandingDue, "BDT")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Badge variant={c.isArchived ? "muted" : "success"}>
                        {c.isArchived ? "Archived" : "Active"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" title="View Ledger" asChild>
                          <Link href={`/customers/${c.id}`}>
                            <Eye className="w-4 h-4" />
                          </Link>
                        </Button>
                        <Button variant="ghost" size="icon" title="Edit" asChild>
                          <Link href={`/customers/${c.id}/edit`}>
                            <Edit2 className="w-4 h-4" />
                          </Link>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title={c.isArchived ? "Restore" : "Archive"}
                          onClick={() => handleToggleArchive(c)}
                        >
                          {c.isArchived ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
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

      {/* One-Click Market Due Summary Modal */}
      {showMarketDueModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <div>
                <h2 className="text-lg font-bold">One-Click Market Due Summary</h2>
                <p className="text-xs text-muted-foreground">
                  As of {new Date().toLocaleDateString("en-BD")} · {marketDueRows.length} customers with outstanding balance
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={exportMarketDueCsv}>
                  <Download className="w-4 h-4 mr-1" />
                  CSV
                </Button>
                <Button variant="outline" size="sm" onClick={() => window.print()}>
                  <Printer className="w-4 h-4 mr-1" />
                  Print
                </Button>
                <Button variant="ghost" size="icon" onClick={() => setShowMarketDueModal(false)}>
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </div>
            <div className="overflow-y-auto p-6 space-y-4">
              <div className="p-4 rounded-xl bg-danger/10 border border-danger/20 flex items-center justify-between">
                <span className="font-semibold text-sm">Total Outstanding Market Due</span>
                <span className="text-xl font-bold font-mono text-danger">
                  {formatMoney(summary.totalMarketDue, "BDT")}
                </span>
              </div>
              {marketDueRows.length === 0 ? (
                <p className="text-sm text-center text-muted-foreground py-8">No outstanding customer dues.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                      <th className="py-2 text-left">Customer</th>
                      <th className="py-2 text-left">Phone</th>
                      <th className="py-2 text-right">Billed</th>
                      <th className="py-2 text-right">Collected</th>
                      <th className="py-2 text-right">Due Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {marketDueRows.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5 font-medium">
                          <Link href={`/customers/${c.id}`} className="hover:underline text-primary">
                            {c.name}
                          </Link>
                        </td>
                        <td className="py-2.5 text-muted-foreground">{c.phone || "—"}</td>
                        <td className="py-2.5 text-right font-mono">{formatMoney(c.totalSales, "BDT")}</td>
                        <td className="py-2.5 text-right font-mono text-success">{formatMoney(c.totalCollected, "BDT")}</td>
                        <td className="py-2.5 text-right font-mono font-bold text-danger">
                          {formatMoney(c.outstandingDue, "BDT")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
