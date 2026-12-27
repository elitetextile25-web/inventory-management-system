"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Edit2,
  Archive,
  RotateCcw,
  Trash2,
  Printer,
  Download,
  DollarSign,
  Globe,
  Phone,
  Mail,
  MapPin,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { formatDate } from "@/lib/utils";
import { toast } from "sonner";

export default function SupplierDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(true);
  const [accounts, setAccounts] = React.useState<any[]>([]);
  const [showPayModal, setShowPayModal] = React.useState(false);
  const [payForm, setPayForm] = React.useState({
    purchaseOrderId: "",
    amount: "",
    currency: "BDT",
    exchangeRate: "1",
    cashAccountId: "",
    method: "BANK",
    reference: "",
    paymentDate: new Date().toISOString().slice(0, 10),
    notes: "",
  });
  const [submitting, setSubmitting] = React.useState(false);

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      const [supRes, accRes] = await Promise.all([
        fetch(`/api/suppliers/${params.id}`),
        fetch("/api/settings/payment-methods"),
      ]);
      const supJson = await supRes.json();
      if (!supRes.ok) throw new Error(supJson.error || "Failed to load supplier");
      setData(supJson);

      const cur = supJson.supplier?.currency || "BDT";
      const rate = cur === "RMB" ? String(supJson.summary?.currentRmbRate || 17) : "1";
      setPayForm((f) => ({ ...f, currency: cur, exchangeRate: rate }));

      if (accRes.ok) {
        const accJson = await accRes.json();
        setAccounts(accJson.accounts || []);
        if (accJson.accounts?.length) {
          setPayForm((f) => ({ ...f, cashAccountId: f.cashAccountId || accJson.accounts[0].id }));
        }
      }
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const handleToggleArchive = async () => {
    if (!data?.supplier) return;
    const nextArchived = !data.supplier.isArchived;
    if (!confirm(`${nextArchived ? "Archive" : "Restore"} this supplier?`)) return;
    try {
      const res = await fetch(`/api/suppliers/${params.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived: nextArchived }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update");
      toast.success(nextArchived ? "Supplier archived" : "Supplier restored");
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleDelete = async () => {
    if (!confirm("Attempt permanent deletion? Suppliers with linked transactions cannot be deleted.")) return;
    try {
      const res = await fetch(`/api/suppliers/${params.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Cannot delete supplier");
      toast.success("Supplier deleted");
      router.push("/suppliers");
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(payForm.amount);
    const rate = payForm.currency === "RMB" ? Number(payForm.exchangeRate) : 1;
    if (!amt || amt <= 0) {
      toast.error("Valid payment amount required");
      return;
    }
    if (payForm.currency === "RMB" && (!rate || rate <= 0)) {
      toast.error("Valid RMB to BDT exchange rate is required");
      return;
    }
    try {
      setSubmitting(true);
      const res = await fetch("/api/accounts/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "PURCHASE_PAYMENT",
          supplierId: params.id,
          purchaseOrderId: payForm.purchaseOrderId || null,
          cashAccountId: payForm.cashAccountId || null,
          method: payForm.method,
          currency: payForm.currency,
          exchangeRate: rate,
          amount: amt,
          reference: payForm.reference || undefined,
          paymentDate: payForm.paymentDate,
          notes: payForm.notes || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to record supplier payment");
      toast.success("Supplier payment recorded");
      setShowPayModal(false);
      setPayForm((f) => ({ ...f, amount: "", purchaseOrderId: "", reference: "", notes: "" }));
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const exportCsv = () => {
    if (!data) return;
    const rows = [
      ["Date", "Type", "Reference", "Description", "Currency", "Rate", "Debit (Billed)", "Credit (Paid)", "BDT Snapshot", "Balance"],
      ...data.ledger.map((r: any) => [
        formatDate(r.date),
        r.type,
        r.reference,
        r.description,
        r.currency,
        r.exchangeRate,
        r.debit.toFixed(2),
        r.credit.toFixed(2),
        r.bdtSnapshot.toFixed(2),
        r.balance.toFixed(2),
      ]),
    ];
    const csv = rows.map((r: any[]) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `supplier-ledger-${data.supplier.name.replace(/\s+/g, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <div className="py-12 text-center text-muted-foreground">Loading supplier ledger...</div>;
  if (!data?.supplier) return <div className="py-12 text-center text-danger">Supplier not found.</div>;

  const { supplier, summary, openPOs, ledger } = data;
  const cur = summary.currency || "BDT";

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/suppliers">
              <ArrowLeft className="w-4 h-4" />
            </Link>
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold">{supplier.name}</h1>
              <Badge variant={cur === "RMB" ? "default" : "outline"}>{cur}</Badge>
              <Badge variant={supplier.isArchived ? "muted" : "success"}>
                {supplier.isArchived ? "Archived" : "Active"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {supplier.country} {supplier.company ? `· ${supplier.company}` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setShowPayModal(true)}>
            <DollarSign className="w-4 h-4 mr-1" />
            Pay Supplier ({cur})
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv}>
            <Download className="w-4 h-4 mr-1" />
            CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1" />
            Print
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/suppliers/${supplier.id}/edit`}>
              <Edit2 className="w-4 h-4 mr-1" />
              Edit
            </Link>
          </Button>
          <Button variant="outline" size="sm" onClick={handleToggleArchive}>
            {supplier.isArchived ? <RotateCcw className="w-4 h-4 mr-1" /> : <Archive className="w-4 h-4 mr-1" />}
            {supplier.isArchived ? "Restore" : "Archive"}
          </Button>
          <Button variant="outline" size="sm" className="text-danger" onClick={handleDelete}>
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 space-y-2 text-xs">
            <p className="font-semibold text-sm">Supplier Info</p>
            <div className="flex items-center gap-2 text-muted-foreground">
              <Globe className="w-3.5 h-3.5" />
              <span>{supplier.country} · Currency: {cur}</span>
            </div>
            <div className="flex items-center gap-2 text-muted-foreground">
              <Phone className="w-3.5 h-3.5" />
              <span>{supplier.phone || "No phone"}</span>
            </div>
            <div className="flex items-center gap-2 text-muted-foreground">
              <Mail className="w-3.5 h-3.5" />
              <span>{supplier.email || "No email"}</span>
            </div>
            <div className="flex items-center gap-2 text-muted-foreground">
              <MapPin className="w-3.5 h-3.5" />
              <span>{supplier.address || "No address"}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-primary">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Total Purchased</p>
            <p className="text-2xl font-bold font-mono mt-1">{formatMoney(summary.totalPurchased, cur)}</p>
            {cur === "RMB" && (
              <p className="text-xs text-muted-foreground mt-1">
                Historical BDT: {formatMoney(summary.totalPurchasedBdt, "BDT")}
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-success">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Total Paid</p>
            <p className="text-2xl font-bold font-mono text-success mt-1">{formatMoney(summary.totalPaid, cur)}</p>
            {cur === "RMB" && (
              <p className="text-xs text-muted-foreground mt-1">
                Booked BDT: {formatMoney(summary.totalPaidBdt, "BDT")}
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-danger">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Remaining Payable</p>
            <p className="text-2xl font-bold font-mono text-danger mt-1">{formatMoney(summary.outstandingDue, cur)}</p>
            {cur === "RMB" && (
              <p className="text-xs text-muted-foreground mt-1">
                Indicative @ {summary.currentRmbRate}: {formatMoney(summary.indicativeDueBdt, "BDT")}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Ledger Table */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Supplier / China Ledger (Historical Rate Snapshots Preserved)</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Type</th>
                <th className="px-4 py-3 text-left">Reference</th>
                <th className="px-4 py-3 text-left">Description</th>
                <th className="px-4 py-3 text-right">Debit (Bill)</th>
                <th className="px-4 py-3 text-right">Credit (Paid)</th>
                <th className="px-4 py-3 text-right">Rate</th>
                <th className="px-4 py-3 text-right">BDT Snapshot</th>
                <th className="px-4 py-3 text-right">Balance ({cur})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {ledger.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground">
                    No supplier transactions yet.
                  </td>
                </tr>
              ) : (
                ledger.map((row: any) => (
                  <tr key={row.id} className="hover:bg-muted/20">
                    <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap">{formatDate(row.date)}</td>
                    <td className="px-4 py-2.5">
                      <Badge variant="outline" className="text-[10px]">
                        {row.type}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs">
                      {row.href ? (
                        <Link href={row.href} className="text-primary hover:underline">
                          {row.reference}
                        </Link>
                      ) : (
                        row.reference
                      )}
                    </td>
                    <td className="px-4 py-2.5">{row.description}</td>
                    <td className="px-4 py-2.5 text-right font-mono">
                      {row.debit > 0 ? formatMoney(row.debit, row.currency) : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-success">
                      {row.credit > 0 ? formatMoney(row.credit, row.currency) : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs text-muted-foreground">
                      {row.currency === "RMB" ? row.exchangeRate.toFixed(4) : "1.0000"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs text-muted-foreground">
                      {formatMoney(row.bdtSnapshot, "BDT")}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">
                      {formatMoney(row.balance, cur)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Pay Supplier Modal */}
      {showPayModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <h3 className="text-lg font-bold">Record Supplier Payment ({cur})</h3>
            <form onSubmit={handleRecordPayment} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Against Purchase Order (Optional)</label>
                <select
                  value={payForm.purchaseOrderId}
                  onChange={(e) => setPayForm((f) => ({ ...f, purchaseOrderId: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">General Supplier Payment</option>
                  {openPOs.map((po: any) => (
                    <option key={po.id} value={po.id}>
                      {po.orderNumber} — Due: {formatMoney(po.dueAmount, po.currency)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Amount ({payForm.currency}) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={payForm.amount}
                    onChange={(e) => setPayForm((f) => ({ ...f, amount: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Date</label>
                  <input
                    type="date"
                    value={payForm.paymentDate}
                    onChange={(e) => setPayForm((f) => ({ ...f, paymentDate: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
              </div>
              {payForm.currency === "RMB" && (
                <div className="p-3 rounded-lg bg-purple-500/10 border border-purple-500/20 space-y-2">
                  <label className="block text-xs font-semibold">
                    Actual Exchange Rate Used (1 RMB = ? BDT) *
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.01"
                    required
                    value={payForm.exchangeRate}
                    onChange={(e) => setPayForm((f) => ({ ...f, exchangeRate: e.target.value }))}
                    className="w-full h-9 rounded-lg border border-input bg-background px-3 text-sm font-mono"
                  />
                  <p className="text-xs text-muted-foreground">
                    Booked BDT Equivalent:{" "}
                    <span className="font-mono font-semibold text-foreground">
                      {formatMoney((Number(payForm.amount) || 0) * (Number(payForm.exchangeRate) || 0), "BDT")}
                    </span>
                  </p>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Paid From Account</label>
                  <select
                    value={payForm.cashAccountId}
                    onChange={(e) => setPayForm((f) => ({ ...f, cashAccountId: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.currency || "BDT"})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Method</label>
                  <select
                    value={payForm.method}
                    onChange={(e) => setPayForm((f) => ({ ...f, method: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="BANK">Bank / TT / Wire</option>
                    <option value="CASH">Cash</option>
                    <option value="MOBILE_BANKING">Mobile Banking</option>
                    <option value="CHEQUE">Cheque</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Reference / Notes</label>
                <input
                  type="text"
                  value={payForm.notes}
                  onChange={(e) => setPayForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="TT Ref # or remarks"
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowPayModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Saving..." : "Confirm Payment"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
