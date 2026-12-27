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
  FileText,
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

export default function CustomerDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(true);
  const [showReceiptModal, setShowReceiptModal] = React.useState(false);
  const [accounts, setAccounts] = React.useState<any[]>([]);
  const [receiptForm, setReceiptForm] = React.useState({
    saleId: "",
    amount: "",
    cashAccountId: "",
    method: "CASH",
    reference: "",
    paymentDate: new Date().toISOString().slice(0, 10),
    notes: "",
  });
  const [submitting, setSubmitting] = React.useState(false);

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      const [custRes, accRes] = await Promise.all([
        fetch(`/api/customers/${params.id}`),
        fetch("/api/settings/payment-methods"),
      ]);
      const custJson = await custRes.json();
      if (!custRes.ok) throw new Error(custJson.error || "Failed to load customer");
      setData(custJson);

      if (accRes.ok) {
        const accJson = await accRes.json();
        setAccounts(accJson.accounts || []);
        if (accJson.accounts?.length && !receiptForm.cashAccountId) {
          setReceiptForm((f) => ({ ...f, cashAccountId: accJson.accounts[0].id }));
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
    if (!data?.customer) return;
    const nextArchived = !data.customer.isArchived;
    if (!confirm(`${nextArchived ? "Archive" : "Restore"} this customer?`)) return;
    try {
      const res = await fetch(`/api/customers/${params.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived: nextArchived }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update");
      toast.success(nextArchived ? "Customer archived" : "Customer restored");
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleDelete = async () => {
    if (!confirm("Attempt permanent deletion? Customers with linked transactions cannot be deleted.")) return;
    try {
      const res = await fetch(`/api/customers/${params.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Cannot delete customer");
      toast.success("Customer deleted");
      router.push("/customers");
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleRecordReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(receiptForm.amount);
    if (!amt || amt <= 0) {
      toast.error("Valid receipt amount is required");
      return;
    }
    try {
      setSubmitting(true);
      const res = await fetch("/api/accounts/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "SALE_PAYMENT",
          customerId: params.id,
          saleId: receiptForm.saleId || null,
          cashAccountId: receiptForm.cashAccountId || null,
          method: receiptForm.method,
          currency: "BDT",
          exchangeRate: 1,
          amount: amt,
          reference: receiptForm.reference || undefined,
          paymentDate: receiptForm.paymentDate,
          notes: receiptForm.notes || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to record receipt");
      toast.success("Customer receipt recorded");
      setShowReceiptModal(false);
      setReceiptForm((f) => ({ ...f, amount: "", saleId: "", reference: "", notes: "" }));
      loadData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const exportLedgerCsv = () => {
    if (!data) return;
    const rows = [
      ["Date", "Type", "Reference", "Description", "Debit (BDT)", "Credit (BDT)", "Balance (BDT)"],
      ...data.ledger.map((r: any) => [
        formatDate(r.date),
        r.type,
        r.reference,
        r.description,
        r.debit.toFixed(2),
        r.credit.toFixed(2),
        r.balance.toFixed(2),
      ]),
    ];
    const csv = rows.map((r: any[]) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `customer-ledger-${data.customer.name.replace(/\s+/g, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return <div className="py-12 text-center text-muted-foreground">Loading customer ledger...</div>;
  }

  if (!data?.customer) {
    return <div className="py-12 text-center text-danger">Customer not found.</div>;
  }

  const { customer, summary, openInvoices, ledger } = data;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/customers">
              <ArrowLeft className="w-4 h-4" />
            </Link>
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold">{customer.name}</h1>
              <Badge variant={customer.isArchived ? "muted" : "success"}>
                {customer.isArchived ? "Archived" : "Active"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              ID: {customer.id} {customer.company ? `· ${customer.company}` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setShowReceiptModal(true)}>
            <DollarSign className="w-4 h-4 mr-1" />
            Record Receipt
          </Button>
          <Button variant="outline" size="sm" onClick={exportLedgerCsv}>
            <Download className="w-4 h-4 mr-1" />
            CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1" />
            Print
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/customers/${customer.id}/edit`}>
              <Edit2 className="w-4 h-4 mr-1" />
              Edit
            </Link>
          </Button>
          <Button variant="outline" size="sm" onClick={handleToggleArchive}>
            {customer.isArchived ? <RotateCcw className="w-4 h-4 mr-1" /> : <Archive className="w-4 h-4 mr-1" />}
            {customer.isArchived ? "Restore" : "Archive"}
          </Button>
          <Button variant="outline" size="sm" className="text-danger" onClick={handleDelete}>
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Contact + KPIs */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <Card className="lg:col-span-1">
          <CardContent className="p-4 space-y-2 text-xs">
            <p className="font-semibold text-sm">Contact Details</p>
            <div className="flex items-center gap-2 text-muted-foreground">
              <Phone className="w-3.5 h-3.5" />
              <span>{customer.phone || "No phone"}</span>
            </div>
            <div className="flex items-center gap-2 text-muted-foreground">
              <Mail className="w-3.5 h-3.5" />
              <span>{customer.email || "No email"}</span>
            </div>
            <div className="flex items-center gap-2 text-muted-foreground">
              <MapPin className="w-3.5 h-3.5" />
              <span>{customer.address || "No address"}</span>
            </div>
            {customer.notes && <p className="pt-2 border-t border-border text-muted-foreground">{customer.notes}</p>}
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-primary">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Total Billed</p>
            <p className="text-2xl font-bold font-mono mt-1">{formatMoney(summary.totalInvoiced, "BDT")}</p>
            <p className="text-xs text-muted-foreground mt-1">Opening: {formatMoney(summary.openingBalance, "BDT")}</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-success">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Total Collected</p>
            <p className="text-2xl font-bold font-mono text-success mt-1">{formatMoney(summary.totalCollected, "BDT")}</p>
          </CardContent>
        </Card>

        <Card className="border-l-4 border-l-danger">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Outstanding Market Due</p>
            <p className="text-2xl font-bold font-mono text-danger mt-1">{formatMoney(summary.outstandingBalance, "BDT")}</p>
            <p className="text-xs text-muted-foreground mt-1">{summary.openInvoicesCount} open invoice(s)</p>
          </CardContent>
        </Card>
      </div>

      {/* Open Invoices */}
      {openInvoices.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <FileText className="w-4 h-4 text-amber-500" />
              Unpaid / Partially Paid Invoices
            </CardTitle>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                  <th className="px-4 py-2 text-left">Invoice #</th>
                  <th className="px-4 py-2 text-left">Date</th>
                  <th className="px-4 py-2 text-right">Grand Total</th>
                  <th className="px-4 py-2 text-right">Paid</th>
                  <th className="px-4 py-2 text-right">Due</th>
                  <th className="px-4 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {openInvoices.map((inv: any) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-2 font-medium">
                      <Link href={`/sales/${inv.id}`} className="text-primary hover:underline">
                        {inv.invoiceNumber}
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-muted-foreground">{formatDate(inv.saleDate)}</td>
                    <td className="px-4 py-2 text-right font-mono">{formatMoney(inv.grandTotal, "BDT")}</td>
                    <td className="px-4 py-2 text-right font-mono text-success">{formatMoney(inv.paidAmount, "BDT")}</td>
                    <td className="px-4 py-2 text-right font-mono font-bold text-danger">{formatMoney(inv.dueAmount, "BDT")}</td>
                    <td className="px-4 py-2 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setReceiptForm((f) => ({ ...f, saleId: inv.id, amount: String(inv.dueAmount) }));
                          setShowReceiptModal(true);
                        }}
                      >
                        Collect
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Full Customer Ledger */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Customer Account Ledger</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Type</th>
                <th className="px-4 py-3 text-left">Reference</th>
                <th className="px-4 py-3 text-left">Description</th>
                <th className="px-4 py-3 text-right">Debit (Billed)</th>
                <th className="px-4 py-3 text-right">Credit (Paid)</th>
                <th className="px-4 py-3 text-right">Running Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {ledger.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">
                    No ledger transactions yet.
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
                      {row.debit > 0 ? formatMoney(row.debit, "BDT") : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-success">
                      {row.credit > 0 ? formatMoney(row.credit, "BDT") : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold">
                      {formatMoney(row.balance, "BDT")}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Record Receipt Modal */}
      {showReceiptModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <h3 className="text-lg font-bold">Record Customer Receipt</h3>
            <form onSubmit={handleRecordReceipt} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Apply to Invoice (Optional)</label>
                <select
                  value={receiptForm.saleId}
                  onChange={(e) => setReceiptForm((f) => ({ ...f, saleId: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">General Customer Collection (FIFO / Opening)</option>
                  {openInvoices.map((inv: any) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} — Due: {formatMoney(inv.dueAmount, "BDT")}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Amount (BDT) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={receiptForm.amount}
                    onChange={(e) => setReceiptForm((f) => ({ ...f, amount: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Date</label>
                  <input
                    type="date"
                    value={receiptForm.paymentDate}
                    onChange={(e) => setReceiptForm((f) => ({ ...f, paymentDate: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Deposit Account</label>
                  <select
                    value={receiptForm.cashAccountId}
                    onChange={(e) => setReceiptForm((f) => ({ ...f, cashAccountId: e.target.value }))}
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
                  <label className="block text-xs font-semibold mb-1">Payment Method</label>
                  <select
                    value={receiptForm.method}
                    onChange={(e) => setReceiptForm((f) => ({ ...f, method: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="CASH">Cash</option>
                    <option value="BANK">Bank Transfer</option>
                    <option value="MOBILE_BANKING">Mobile Banking</option>
                    <option value="CHEQUE">Cheque</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Reference / Notes</label>
                <input
                  type="text"
                  value={receiptForm.notes}
                  onChange={(e) => setReceiptForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Receipt # or remarks"
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowReceiptModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Saving..." : "Confirm Receipt"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
