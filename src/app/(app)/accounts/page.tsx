"use client";

import * as React from "react";
import {
  Landmark,
  Plus,
  ArrowLeftRight,
  ArrowDownLeft,
  ArrowUpRight,
  RotateCcw,
  Wallet,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { formatDate } from "@/lib/utils";
import { toast } from "sonner";

export default function AccountsPage() {
  const [accounts, setAccounts] = React.useState<any[]>([]);
  const [heads, setHeads] = React.useState<any[]>([]);
  const [payments, setPayments] = React.useState<any[]>([]);
  const [transfers, setTransfers] = React.useState<any[]>([]);
  const [customers, setCustomers] = React.useState<any[]>([]);
  const [suppliers, setSuppliers] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);

  const [selectedAccount, setSelectedAccount] = React.useState("ALL");
  const [fromDate, setFromDate] = React.useState("");
  const [toDate, setToDate] = React.useState("");
  const [activeTab, setActiveTab] = React.useState<"statement" | "transfers" | "heads">("statement");

  const [showTxModal, setShowTxModal] = React.useState(false);
  const [showTransferModal, setShowTransferModal] = React.useState(false);
  const [showHeadModal, setShowHeadModal] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const [txForm, setTxForm] = React.useState({
    type: "SALE_PAYMENT",
    customerId: "",
    supplierId: "",
    cashAccountId: "",
    accountHeadId: "",
    method: "CASH",
    currency: "BDT",
    exchangeRate: "1",
    amount: "",
    reference: "",
    paymentDate: new Date().toISOString().slice(0, 10),
    notes: "",
  });

  const [trForm, setTrForm] = React.useState({
    fromAccountId: "",
    toAccountId: "",
    amount: "",
    exchangeRate: "1",
    transferDate: new Date().toISOString().slice(0, 10),
    notes: "",
  });

  const [headForm, setHeadForm] = React.useState({
    code: "",
    name: "",
    type: "INCOME",
    description: "",
  });

  const loadAll = React.useCallback(async () => {
    try {
      setLoading(true);
      const q = new URLSearchParams();
      if (selectedAccount !== "ALL") q.set("cashAccountId", selectedAccount);
      if (fromDate) q.set("from", fromDate);
      if (toDate) q.set("to", toDate);

      const [aRes, cRes, sRes] = await Promise.all([
        fetch(`/api/accounts/transactions?${q.toString()}`),
        fetch("/api/customers"),
        fetch("/api/suppliers"),
      ]);
      const [aJson, cJson, sJson] = await Promise.all([aRes.json(), cRes.json(), sRes.json()]);
      setAccounts(aJson.accounts || []);
      setHeads(aJson.heads || []);
      setPayments(aJson.payments || []);
      setTransfers(aJson.transfers || []);
      setCustomers(cJson.data || []);
      setSuppliers(sJson.data || []);

      if (aJson.accounts?.length) {
        setTxForm((f) => ({ ...f, cashAccountId: f.cashAccountId || aJson.accounts[0].id }));
        setTrForm((f) => ({
          ...f,
          fromAccountId: f.fromAccountId || aJson.accounts[0].id,
          toAccountId: f.toAccountId || (aJson.accounts[1]?.id || aJson.accounts[0].id),
        }));
      }
    } catch {
      toast.error("Failed to load accounts & transactions");
    } finally {
      setLoading(false);
    }
  }, [selectedAccount, fromDate, toDate]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRecordTx = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/accounts/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...txForm,
          customerId: txForm.type === "SALE_PAYMENT" ? txForm.customerId || null : null,
          supplierId: txForm.type === "PURCHASE_PAYMENT" ? txForm.supplierId || null : null,
          cashAccountId: txForm.cashAccountId || null,
          accountHeadId: txForm.accountHeadId || null,
          amount: Number(txForm.amount),
          exchangeRate: txForm.currency === "RMB" ? Number(txForm.exchangeRate) : 1,
          idempotencyKey: `tx-${Date.now()}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to record transaction");
      toast.success("Transaction posted");
      setShowTxModal(false);
      setTxForm((f) => ({ ...f, amount: "", reference: "", notes: "" }));
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/accounts/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...trForm,
          amount: Number(trForm.amount),
          exchangeRate: Number(trForm.exchangeRate) || 1,
          idempotencyKey: `ftr-${Date.now()}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Transfer failed");
      toast.success("Fund transfer completed (not counted as income or expense)");
      setShowTransferModal(false);
      setTrForm((f) => ({ ...f, amount: "", notes: "" }));
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReverse = async (paymentId: string) => {
    const reason = prompt("Enter reversal reason (original entry remains visible for audit):");
    if (!reason) return;
    try {
      const res = await fetch("/api/accounts/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REVERSE", paymentId, reason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Reversal failed");
      toast.success("Transaction reversed via offsetting entry");
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleCreateHead = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/accounts/heads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(headForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to add account head");
      toast.success("Account head created");
      setShowHeadModal(false);
      setHeadForm({ code: "", name: "", type: "INCOME", description: "" });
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
            <Landmark className="w-6 h-6 text-primary" />
            Accounts, Fund Transfers &amp; Statements
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage cash/bank/MFS accounts, RMB &amp; BDT transactions, fund transfers, and controlled reversals
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowHeadModal(true)}>
            + Account Head
          </Button>
          <Button variant="outline" size="sm" onClick={() => setShowTransferModal(true)}>
            <ArrowLeftRight className="w-4 h-4 mr-1.5" />
            Fund Transfer
          </Button>
          <Button size="sm" onClick={() => setShowTxModal(true)}>
            <Plus className="w-4 h-4 mr-1.5" />
            Record Received / Payment
          </Button>
        </div>
      </div>

      {/* Live Cash & Bank Account Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {accounts.map((a) => (
          <Card key={a.id} className="border-l-4 border-l-primary">
            <CardContent className="p-4">
              <div className="flex justify-between items-start">
                <p className="text-xs font-semibold uppercase text-muted-foreground">{a.name}</p>
                <Badge variant="outline" className="text-[10px]">
                  {a.type} · {a.currency || "BDT"}
                </Badge>
              </div>
              <p className="text-2xl font-bold font-mono mt-2">
                {formatMoney(a.currentBalance, a.currency || "BDT")}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Filters + Tabs */}
      <Card>
        <CardContent className="p-4 flex flex-col md:flex-row gap-3 items-center justify-between">
          <div className="flex gap-2">
            {(["statement", "transfers", "heads"] as const).map((t) => (
              <Button key={t} size="sm" variant={activeTab === t ? "default" : "outline"} onClick={() => setActiveTab(t)}>
                {t === "statement" ? "Account Statement" : t === "transfers" ? "Fund Transfers" : "Account Heads"}
              </Button>
            ))}
          </div>
          {activeTab === "statement" && (
            <div className="flex flex-wrap gap-2 items-center">
              <select
                value={selectedAccount}
                onChange={(e) => setSelectedAccount(e.target.value)}
                className="h-9 rounded-lg border border-input bg-background px-3 text-xs"
              >
                <option value="ALL">All Accounts</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.currency || "BDT"})</option>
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
            </div>
          )}
        </CardContent>
      </Card>

      {activeTab === "statement" && (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                  <th className="px-4 py-3 text-left">Date / Ref</th>
                  <th className="px-4 py-3 text-left">Type / Party</th>
                  <th className="px-4 py-3 text-left">Account / Method</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">BDT Snapshot</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-muted-foreground">Loading statement...</td>
                  </tr>
                ) : payments.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-muted-foreground">No transactions match filters.</td>
                  </tr>
                ) : (
                  payments.map((p) => {
                    const isInflow = p.type === "SALE_PAYMENT" || p.type === "OPENING_BALANCE";
                    return (
                      <tr key={p.id} className="hover:bg-muted/20">
                        <td className="px-4 py-2.5">
                          <div className="font-mono text-xs font-semibold">{p.reference || p.id.slice(-8)}</div>
                          <div className="text-xs text-muted-foreground">{formatDate(p.paymentDate)}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-1.5 text-xs font-semibold">
                            {isInflow ? (
                              <ArrowDownLeft className="w-3.5 h-3.5 text-success" />
                            ) : (
                              <ArrowUpRight className="w-3.5 h-3.5 text-danger" />
                            )}
                            {p.type.replace(/_/g, " ")}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {p.customer?.name || p.supplier?.name || p.notes || "—"}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-xs">
                          <div>{p.cashAccount?.name || "—"}</div>
                          <div className="text-muted-foreground">{p.method}</div>
                        </td>
                        <td className={`px-4 py-2.5 text-right font-mono font-bold ${isInflow ? "text-success" : "text-danger"}`}>
                          {formatMoney(p.amount, p.currency || "BDT")}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs">
                          {formatMoney(p.bdtAmount ?? p.amount, "BDT")}
                          {p.currency === "RMB" && (
                            <div className="text-[10px] text-muted-foreground">@ {Number(p.exchangeRate).toFixed(4)}</div>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <Badge variant={p.status === "VOIDED" ? "danger" : "success"}>{p.status}</Badge>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {p.status === "COMPLETED" && p.type !== "REVERSAL" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-amber-500"
                              onClick={() => handleReverse(p.id)}
                            >
                              <RotateCcw className="w-3.5 h-3.5 mr-1" />
                              Reverse
                            </Button>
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
      )}

      {activeTab === "transfers" && (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                  <th className="px-4 py-3 text-left">Ref / Date</th>
                  <th className="px-4 py-3 text-left">From Account</th>
                  <th className="px-4 py-3 text-left">To Account</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-left">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {transfers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-muted-foreground">No fund transfers yet.</td>
                  </tr>
                ) : (
                  transfers.map((t) => (
                    <tr key={t.id}>
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold">{t.reference}</div>
                        <div className="text-xs text-muted-foreground">{formatDate(t.transferDate)}</div>
                      </td>
                      <td className="px-4 py-3">{t.fromAccount?.name}</td>
                      <td className="px-4 py-3">{t.toAccount?.name}</td>
                      <td className="px-4 py-3 text-right font-mono font-bold">
                        {formatMoney(t.amount, t.currency || "BDT")}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground text-xs">{t.notes || "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {activeTab === "heads" && (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                  <th className="px-4 py-3 text-left">Code</th>
                  <th className="px-4 py-3 text-left">Account Head Name</th>
                  <th className="px-4 py-3 text-left">Type</th>
                  <th className="px-4 py-3 text-left">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {heads.map((h) => (
                  <tr key={h.id}>
                    <td className="px-4 py-2.5 font-mono text-xs">{h.code || "—"}</td>
                    <td className="px-4 py-2.5 font-semibold">{h.name}</td>
                    <td className="px-4 py-2.5"><Badge variant="outline">{h.type}</Badge></td>
                    <td className="px-4 py-2.5 text-muted-foreground text-xs">{h.description || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Record Receipt / Payment Modal */}
      {showTxModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold">Record Receipt or Payment</h3>
            <form onSubmit={handleRecordTx} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Transaction Type</label>
                <select
                  value={txForm.type}
                  onChange={(e) => setTxForm((f) => ({ ...f, type: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="SALE_PAYMENT">Received (Customer Collection)</option>
                  <option value="PURCHASE_PAYMENT">Payment (Supplier Bill / Advance)</option>
                  <option value="REFUND">Customer Refund</option>
                  <option value="ADJUSTMENT">Account Adjustment</option>
                </select>
              </div>
              {txForm.type === "SALE_PAYMENT" && (
                <div>
                  <label className="block text-xs font-semibold mb-1">Customer</label>
                  <select
                    value={txForm.customerId}
                    onChange={(e) => setTxForm((f) => ({ ...f, customerId: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="">-- Select Customer --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              )}
              {txForm.type === "PURCHASE_PAYMENT" && (
                <div>
                  <label className="block text-xs font-semibold mb-1">Supplier</label>
                  <select
                    value={txForm.supplierId}
                    onChange={(e) => {
                      const sup = suppliers.find((s) => s.id === e.target.value);
                      setTxForm((f) => ({
                        ...f,
                        supplierId: e.target.value,
                        currency: sup?.currency || "BDT",
                        exchangeRate: sup?.currency === "RMB" ? "17" : "1",
                      }));
                    }}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="">-- Select Supplier --</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name} ({s.currency})</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Currency</label>
                  <select
                    value={txForm.currency}
                    onChange={(e) =>
                      setTxForm((f) => ({
                        ...f,
                        currency: e.target.value,
                        exchangeRate: e.target.value === "RMB" ? "17" : "1",
                      }))
                    }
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
                    value={txForm.amount}
                    onChange={(e) => setTxForm((f) => ({ ...f, amount: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm font-mono"
                  />
                </div>
              </div>
              {txForm.currency === "RMB" && (
                <div>
                  <label className="block text-xs font-semibold mb-1">RMB → BDT Rate</label>
                  <input
                    type="number"
                    step="0.0001"
                    value={txForm.exchangeRate}
                    onChange={(e) => setTxForm((f) => ({ ...f, exchangeRate: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm font-mono"
                  />
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Account</label>
                  <select
                    value={txForm.cashAccountId}
                    onChange={(e) => setTxForm((f) => ({ ...f, cashAccountId: e.target.value }))}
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
                    value={txForm.method}
                    onChange={(e) => setTxForm((f) => ({ ...f, method: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="CASH">Cash</option>
                    <option value="BANK">Bank</option>
                    <option value="MOBILE_BANKING">Mobile Banking</option>
                    <option value="CHEQUE">Cheque</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Notes</label>
                <input
                  type="text"
                  value={txForm.notes}
                  onChange={(e) => setTxForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowTxModal(false)}>Cancel</Button>
                <Button type="submit" disabled={submitting}>{submitting ? "Posting..." : "Post Transaction"}</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Fund Transfer Modal */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold">Fund Transfer Between Accounts</h3>
            <form onSubmit={handleTransfer} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">From Account</label>
                <select
                  value={trForm.fromAccountId}
                  onChange={(e) => setTrForm((f) => ({ ...f, fromAccountId: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name} ({formatMoney(a.currentBalance, a.currency || "BDT")})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">To Account</label>
                <select
                  value={trForm.toAccountId}
                  onChange={(e) => setTrForm((f) => ({ ...f, toAccountId: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name} ({formatMoney(a.currentBalance, a.currency || "BDT")})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Amount *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={trForm.amount}
                    onChange={(e) => setTrForm((f) => ({ ...f, amount: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Date</label>
                  <input
                    type="date"
                    value={trForm.transferDate}
                    onChange={(e) => setTrForm((f) => ({ ...f, transferDate: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Notes</label>
                <input
                  type="text"
                  value={trForm.notes}
                  onChange={(e) => setTrForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowTransferModal(false)}>Cancel</Button>
                <Button type="submit" disabled={submitting}>{submitting ? "Transferring..." : "Transfer Funds"}</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Account Head Modal */}
      {showHeadModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold">Add Account Head</h3>
            <form onSubmit={handleCreateHead} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Code</label>
                  <input
                    type="text"
                    value={headForm.code}
                    onChange={(e) => setHeadForm((f) => ({ ...f, code: e.target.value }))}
                    placeholder="e.g. 4001"
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Type</label>
                  <select
                    value={headForm.type}
                    onChange={(e) => setHeadForm((f) => ({ ...f, type: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="INCOME">INCOME</option>
                    <option value="EXPENSE">EXPENSE</option>
                    <option value="ASSET">ASSET (Cash/Bank)</option>
                    <option value="LIABILITY">LIABILITY</option>
                    <option value="EQUITY">EQUITY</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Name *</label>
                <input
                  type="text"
                  required
                  value={headForm.name}
                  onChange={(e) => setHeadForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Description</label>
                <input
                  type="text"
                  value={headForm.description}
                  onChange={(e) => setHeadForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowHeadModal(false)}>Cancel</Button>
                <Button type="submit" disabled={submitting}>Save Head</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
