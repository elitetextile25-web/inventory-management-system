"use client";

import * as React from "react";
import { PiggyBank, Plus, HandCoins } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { formatDate } from "@/lib/utils";
import { toast } from "sonner";

export default function CapitalPage() {
  const [data, setData] = React.useState<any>(null);
  const [loansData, setLoansData] = React.useState<any>({ data: [], summary: { totalTakenBalance: 0, totalGivenBalance: 0 } });
  const [showCapModal, setShowCapModal] = React.useState(false);
  const [showLoanModal, setShowLoanModal] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const [capForm, setCapForm] = React.useState({
    type: "CAPITAL_ADDITION",
    partnerName: "",
    amount: "",
    cashAccountId: "",
    txDate: new Date().toISOString().slice(0, 10),
    notes: "",
  });

  const [loanForm, setLoanForm] = React.useState({
    partyName: "",
    partyPhone: "",
    direction: "TAKEN",
    principal: "",
    cashAccountId: "",
    loanDate: new Date().toISOString().slice(0, 10),
    notes: "",
  });

  const loadAll = React.useCallback(async () => {
    try {
      const [cRes, lRes] = await Promise.all([fetch("/api/capital"), fetch("/api/loans")]);
      const [cJson, lJson] = await Promise.all([cRes.json(), lRes.json()]);
      setData(cJson);
      setLoansData(lJson);
      if (cJson.accounts?.length) {
        setCapForm((f) => ({ ...f, cashAccountId: f.cashAccountId || cJson.accounts[0].id }));
        setLoanForm((f) => ({ ...f, cashAccountId: f.cashAccountId || cJson.accounts[0].id }));
      }
    } catch {
      toast.error("Failed to load capital & funds");
    }
  }, []);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveCap = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/capital", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...capForm, amount: Number(capForm.amount) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save capital entry");
      toast.success("Capital movement recorded");
      setShowCapModal(false);
      setCapForm((f) => ({ ...f, amount: "", partnerName: "", notes: "" }));
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/loans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...loanForm, principal: Number(loanForm.principal) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create loan");
      toast.success("Loan recorded in Loan Ledger");
      setShowLoanModal(false);
      setLoanForm((f) => ({ ...f, partyName: "", principal: "", notes: "" }));
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRepayLoan = async (loan: any) => {
    const amtStr = prompt(`Enter repayment amount for ${loan.partyName} (Balance: ${loan.balance}):`);
    if (!amtStr) return;
    const amt = Number(amtStr);
    if (!amt || amt <= 0) return;
    try {
      const res = await fetch("/api/loans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REPAY",
          loanId: loan.id,
          amount: amt,
          cashAccountId: capForm.cashAccountId || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Repayment failed");
      toast.success("Loan repayment recorded");
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const sum = data?.summary;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <PiggyBank className="w-6 h-6 text-primary" />
            Capital, Business Funds &amp; Loan Ledger
          </h1>
          <p className="text-sm text-muted-foreground">
            Track invested capital vs stock valuation, market receivables, cash, and bank balances separately
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowLoanModal(true)}>
            <HandCoins className="w-4 h-4 mr-1" /> Record Loan
          </Button>
          <Button size="sm" onClick={() => setShowCapModal(true)}>
            <Plus className="w-4 h-4 mr-1" /> Capital Movement
          </Button>
        </div>
      </div>

      {sum && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <Card className="border-l-4 border-l-primary">
            <CardContent className="p-4">
              <p className="text-xs font-semibold uppercase text-muted-foreground">Net Invested Capital</p>
              <p className="text-xl font-bold font-mono mt-1">{formatMoney(sum.netInvestedCapital, "BDT")}</p>
              <p className="text-[11px] text-muted-foreground mt-1">
                Withdrawn: {formatMoney(sum.withdrawals, "BDT")}
              </p>
            </CardContent>
          </Card>
          <Card className="border-l-4 border-l-purple-500">
            <CardContent className="p-4">
              <p className="text-xs font-semibold uppercase text-muted-foreground">Tied in Stock</p>
              <p className="text-xl font-bold font-mono text-purple-500 mt-1">{formatMoney(sum.stockValue, "BDT")}</p>
            </CardContent>
          </Card>
          <Card className="border-l-4 border-l-amber-500">
            <CardContent className="p-4">
              <p className="text-xs font-semibold uppercase text-muted-foreground">Market Receivables</p>
              <p className="text-xl font-bold font-mono text-amber-500 mt-1">{formatMoney(sum.marketReceivables, "BDT")}</p>
            </CardContent>
          </Card>
          <Card className="border-l-4 border-l-success">
            <CardContent className="p-4">
              <p className="text-xs font-semibold uppercase text-muted-foreground">Live Cash Balance</p>
              <p className="text-xl font-bold font-mono text-success mt-1">{formatMoney(sum.cashBalance, "BDT")}</p>
            </CardContent>
          </Card>
          <Card className="border-l-4 border-l-blue-500">
            <CardContent className="p-4">
              <p className="text-xs font-semibold uppercase text-muted-foreground">Live Bank / MFS</p>
              <p className="text-xl font-bold font-mono text-blue-500 mt-1">{formatMoney(sum.bankBalance, "BDT")}</p>
            </CardContent>
          </Card>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Capital Contributions &amp; Withdrawals</CardTitle>
            <CardDescription>Not counted as sales revenue.</CardDescription>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                  <th className="px-4 py-2.5 text-left">Date / Ref</th>
                  <th className="px-4 py-2.5 text-left">Partner</th>
                  <th className="px-4 py-2.5 text-left">Type</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(data?.transactions || []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-muted-foreground">No capital entries yet.</td>
                  </tr>
                ) : (
                  data.transactions.map((t: any) => (
                    <tr key={t.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-mono text-xs">{t.reference}</div>
                        <div className="text-xs text-muted-foreground">{formatDate(t.txDate)}</div>
                      </td>
                      <td className="px-4 py-2.5 font-medium">{t.partnerName}</td>
                      <td className="px-4 py-2.5">
                        <Badge variant={t.type === "OWNER_WITHDRAWAL" ? "danger" : "success"} className="text-[10px]">
                          {t.type.replace(/_/g, " ")}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold">
                        {formatMoney(t.amount, "BDT")}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Loan Ledger (Taken &amp; Given)</CardTitle>
            <CardDescription>
              Payable Loans: {formatMoney(loansData.summary?.totalTakenBalance || 0, "BDT")} · Receivable:{" "}
              {formatMoney(loansData.summary?.totalGivenBalance || 0, "BDT")}
            </CardDescription>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                  <th className="px-4 py-2.5 text-left">Party / Ref</th>
                  <th className="px-4 py-2.5 text-left">Type</th>
                  <th className="px-4 py-2.5 text-right">Principal</th>
                  <th className="px-4 py-2.5 text-right">Balance</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(loansData.data || []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-muted-foreground">No loans recorded.</td>
                  </tr>
                ) : (
                  loansData.data.map((l: any) => (
                    <tr key={l.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{l.partyName}</div>
                        <div className="text-xs font-mono text-muted-foreground">{l.reference}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant={l.direction === "TAKEN" ? "warning" : "default"} className="text-[10px]">
                          {l.direction}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">{formatMoney(l.principal, "BDT")}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-danger">
                        {formatMoney(l.balance, "BDT")}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {Number(l.balance) > 0 && (
                          <Button size="sm" variant="outline" onClick={() => handleRepayLoan(l)}>
                            Repay
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {showCapModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold">Record Capital Movement</h3>
            <form onSubmit={handleSaveCap} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Type</label>
                <select
                  value={capForm.type}
                  onChange={(e) => setCapForm((f) => ({ ...f, type: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="OPENING_CAPITAL">Opening Capital</option>
                  <option value="CAPITAL_ADDITION">Additional Capital Invested</option>
                  <option value="OWNER_WITHDRAWAL">Owner / Partner Withdrawal</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Owner / Partner Name *</label>
                <input
                  type="text"
                  required
                  value={capForm.partnerName}
                  onChange={(e) => setCapForm((f) => ({ ...f, partnerName: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Amount (BDT) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={capForm.amount}
                    onChange={(e) => setCapForm((f) => ({ ...f, amount: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Date</label>
                  <input
                    type="date"
                    value={capForm.txDate}
                    onChange={(e) => setCapForm((f) => ({ ...f, txDate: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Cash / Bank Account</label>
                <select
                  value={capForm.cashAccountId}
                  onChange={(e) => setCapForm((f) => ({ ...f, cashAccountId: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  {(data?.accounts || []).map((a: any) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowCapModal(false)}>Cancel</Button>
                <Button type="submit" disabled={submitting}>Save Entry</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showLoanModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold">Record Business Loan</h3>
            <form onSubmit={handleSaveLoan} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Direction</label>
                <select
                  value={loanForm.direction}
                  onChange={(e) => setLoanForm((f) => ({ ...f, direction: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="TAKEN">Loan Taken (Liability / Cash In)</option>
                  <option value="GIVEN">Loan Given (Receivable / Cash Out)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Party / Lender Name *</label>
                <input
                  type="text"
                  required
                  value={loanForm.partyName}
                  onChange={(e) => setLoanForm((f) => ({ ...f, partyName: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Principal (BDT) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={loanForm.principal}
                    onChange={(e) => setLoanForm((f) => ({ ...f, principal: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Account</label>
                  <select
                    value={loanForm.cashAccountId}
                    onChange={(e) => setLoanForm((f) => ({ ...f, cashAccountId: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    {(data?.accounts || []).map((a: any) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowLoanModal(false)}>Cancel</Button>
                <Button type="submit" disabled={submitting}>Save Loan</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
