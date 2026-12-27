"use client";

import * as React from "react";
import { Plus, Wallet, Printer, Download } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge, EmptyState } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { formatDate } from "@/lib/utils";
import { toast } from "sonner";

export default function ExpensesPage() {
  const [expenses, setExpenses] = React.useState<any[]>([]);
  const [categories, setCategories] = React.useState<any[]>([]);
  const [accounts, setAccounts] = React.useState<any[]>([]);
  const [summary, setSummary] = React.useState({ today: 0, thisMonth: 0, thisYear: 0, filteredTotal: 0 });
  const [loading, setLoading] = React.useState(true);
  const [showModal, setShowModal] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const [categoryFilter, setCategoryFilter] = React.useState("ALL");
  const [fromDate, setFromDate] = React.useState("");
  const [toDate, setToDate] = React.useState("");

  const [form, setForm] = React.useState({
    categoryId: "",
    amount: "",
    expenseDate: new Date().toISOString().slice(0, 10),
    paymentMethod: "CASH",
    cashAccountId: "",
    reference: "",
    attachmentUrl: "",
    notes: "",
  });

  const loadAll = React.useCallback(async () => {
    try {
      setLoading(true);
      const q = new URLSearchParams();
      if (categoryFilter !== "ALL") q.set("categoryId", categoryFilter);
      if (fromDate) q.set("from", fromDate);
      if (toDate) q.set("to", toDate);

      const res = await fetch(`/api/expenses?${q.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load expenses");
      setExpenses(json.data || []);
      setCategories(json.categories || []);
      setAccounts(json.accounts || []);
      if (json.summary) setSummary(json.summary);

      if (json.categories?.length) {
        setForm((f) => ({ ...f, categoryId: f.categoryId || json.categories[0].id }));
      }
      if (json.accounts?.length) {
        setForm((f) => ({ ...f, cashAccountId: f.cashAccountId || json.accounts[0].id }));
      }
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, fromDate, toDate]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          amount: Number(form.amount),
          status: "PAID",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to record expense");
      toast.success("Office expense recorded & linked to account ledger");
      setShowModal(false);
      setForm((f) => ({ ...f, amount: "", reference: "", attachmentUrl: "", notes: "" }));
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Wallet className="w-6 h-6 text-primary" />
            Office Expenses &amp; Daily Expense Report
          </h1>
          <p className="text-sm text-muted-foreground">
            Daily, monthly, and yearly operating expense ledger linked directly to cash/bank accounts
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1" /> Print
          </Button>
          <Button size="sm" onClick={() => setShowModal(true)}>
            <Plus className="w-4 h-4 mr-1" /> Add Expense
          </Button>
        </div>
      </div>

      {/* Daily / Monthly / Yearly Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <Card className="border-l-4 border-l-danger">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Today&apos;s Expenses</p>
            <p className="text-2xl font-bold font-mono text-danger mt-1">{formatMoney(summary.today, "BDT")}</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-amber-500">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">This Month</p>
            <p className="text-2xl font-bold font-mono text-amber-500 mt-1">{formatMoney(summary.thisMonth, "BDT")}</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-primary">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">This Year</p>
            <p className="text-2xl font-bold font-mono mt-1">{formatMoney(summary.thisYear, "BDT")}</p>
          </CardContent>
        </Card>
        <Card className="border-l-4 border-l-blue-500">
          <CardContent className="p-4">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Filtered Total</p>
            <p className="text-2xl font-bold font-mono mt-1">{formatMoney(summary.filteredTotal, "BDT")}</p>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-wrap gap-3 items-center">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-3 text-xs"
          >
            <option value="ALL">All Expense Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
          />
        </CardContent>
      </Card>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Category</th>
                <th className="px-4 py-3 text-left">Description / Ref</th>
                <th className="px-4 py-3 text-left">Account / Method</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted-foreground">Loading expenses...</td>
                </tr>
              ) : expenses.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <EmptyState
                      icon={<Wallet className="w-12 h-12" />}
                      title="No expenses recorded"
                      action={
                        <Button size="sm" onClick={() => setShowModal(true)}>
                          <Plus className="w-4 h-4 mr-1" /> Add Expense
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                expenses.map((e) => (
                  <tr key={e.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3 text-muted-foreground">{formatDate(e.expenseDate)}</td>
                    <td className="px-4 py-3 font-medium">{e.category?.name}</td>
                    <td className="px-4 py-3 text-xs">
                      <div>{e.notes || "—"}</div>
                      {e.reference && <div className="font-mono text-muted-foreground">{e.reference}</div>}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div>{e.cashAccount?.name || "—"}</div>
                      <div className="text-muted-foreground">{e.paymentMethod}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-danger">
                      {formatMoney(e.amount, "BDT")}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <StatusBadge status={e.status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold">Record Office Expense</h3>
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Category *</label>
                <select
                  required
                  value={form.categoryId}
                  onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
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
                    value={form.amount}
                    onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Expense Date *</label>
                  <input
                    type="date"
                    required
                    value={form.expenseDate}
                    onChange={(e) => setForm((f) => ({ ...f, expenseDate: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Paid From Account</label>
                  <select
                    value={form.cashAccountId}
                    onChange={(e) => setForm((f) => ({ ...f, cashAccountId: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Method</label>
                  <select
                    value={form.paymentMethod}
                    onChange={(e) => setForm((f) => ({ ...f, paymentMethod: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="CASH">Cash</option>
                    <option value="BANK">Bank</option>
                    <option value="MOBILE_BANKING">Mobile Banking</option>
                    <option value="CARD">Card</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Voucher / Attachment URL</label>
                <input
                  type="text"
                  value={form.attachmentUrl}
                  onChange={(e) => setForm((f) => ({ ...f, attachmentUrl: e.target.value }))}
                  placeholder="Optional receipt link or voucher #"
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Description / Notes</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full rounded-lg border border-input bg-background p-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowModal(false)}>Cancel</Button>
                <Button type="submit" disabled={submitting}>{submitting ? "Saving..." : "Save Expense"}</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
