"use client";

import * as React from "react";
import { UserCheck, Plus, DollarSign, Calendar } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatMoney } from "@/lib/currency";
import { formatDate } from "@/lib/utils";
import { toast } from "sonner";

export default function EmployeesPage() {
  const [employees, setEmployees] = React.useState<any[]>([]);
  const [accounts, setAccounts] = React.useState<any[]>([]);
  const [salaryMonth, setSalaryMonth] = React.useState(new Date().toISOString().slice(0, 7));
  const [showAddEmp, setShowAddEmp] = React.useState(false);
  const [showAdvance, setShowAdvance] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const [empForm, setEmpForm] = React.useState({
    name: "",
    phone: "",
    designation: "",
    department: "",
    baseSalary: "",
  });

  const [advForm, setAdvForm] = React.useState({
    employeeId: "",
    amount: "",
    cashAccountId: "",
    notes: "",
  });

  const loadAll = React.useCallback(async () => {
    try {
      const [eRes, aRes] = await Promise.all([fetch("/api/employees"), fetch("/api/settings/payment-methods")]);
      const [eJson, aJson] = await Promise.all([eRes.json(), aRes.json()]);
      setEmployees(eJson.data || []);
      setAccounts(aJson.accounts || []);
      if (eJson.data?.length) setAdvForm((f) => ({ ...f, employeeId: f.employeeId || eJson.data[0].id }));
      if (aJson.accounts?.length) setAdvForm((f) => ({ ...f, cashAccountId: f.cashAccountId || aJson.accounts[0].id }));
    } catch {
      toast.error("Failed to load employees");
    }
  }, []);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAddEmp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...empForm, baseSalary: Number(empForm.baseSalary) || 0 }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to add employee");
      toast.success("Employee added");
      setShowAddEmp(false);
      setEmpForm({ name: "", phone: "", designation: "", department: "", baseSalary: "" });
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateSalaries = async () => {
    try {
      const res = await fetch("/api/employees/salary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "GENERATE", salaryMonth }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to generate salaries");
      toast.success(`Generated ${json.generatedCount} salary sheet(s) for ${salaryMonth}`);
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handlePaySalary = async (recId: string) => {
    try {
      const res = await fetch("/api/employees/salary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "PAY",
          salaryRecordId: recId,
          cashAccountId: accounts[0]?.id || null,
          paymentMethod: "CASH",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Payment failed");
      toast.success("Salary paid & posted to account ledger");
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleGiveAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/employees/salary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ADVANCE", ...advForm, amount: Number(advForm.amount) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Advance failed");
      toast.success("Salary advance recorded");
      setShowAdvance(false);
      setAdvForm((f) => ({ ...f, amount: "", notes: "" }));
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const allSalaryRecords = employees
    .flatMap((e) => (e.salaryRecords || []).map((sr: any) => ({ ...sr, employeeName: e.name, employeeCode: e.employeeCode })))
    .sort((a, b) => b.salaryMonth.localeCompare(a.salaryMonth));

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <UserCheck className="w-6 h-6 text-primary" />
            Employees, Salary &amp; Payroll
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage staff roster, monthly salary generation, salary advances, payment history, and top ledger
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={salaryMonth}
            onChange={(e) => setSalaryMonth(e.target.value)}
            className="h-9 rounded-lg border border-input bg-background px-2 text-xs"
          />
          <Button variant="outline" size="sm" onClick={handleGenerateSalaries}>
            <Calendar className="w-4 h-4 mr-1" /> Generate Month Salary
          </Button>
          <Button variant="outline" size="sm" onClick={() => setShowAdvance(true)}>
            <DollarSign className="w-4 h-4 mr-1" /> Salary Advance
          </Button>
          <Button size="sm" onClick={() => setShowAddEmp(true)}>
            <Plus className="w-4 h-4 mr-1" /> Add Employee
          </Button>
        </div>
      </div>

      {/* Employee Top Ledger */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Employee Top Ledger</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                <th className="px-4 py-3 text-left">Code / Name</th>
                <th className="px-4 py-3 text-left">Designation</th>
                <th className="px-4 py-3 text-right">Base Salary</th>
                <th className="px-4 py-3 text-right">Pending Advances</th>
                <th className="px-4 py-3 text-right">Total Paid Salary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {employees.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-muted-foreground">No employees added yet.</td>
                </tr>
              ) : (
                employees.map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{e.name}</div>
                      <div className="text-xs font-mono text-muted-foreground">{e.employeeCode} · {e.phone || "—"}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">{e.designation || "—"}</td>
                    <td className="px-4 py-3 text-right font-mono">{formatMoney(e.baseSalary, "BDT")}</td>
                    <td className="px-4 py-3 text-right font-mono text-amber-500">
                      {formatMoney(e.pendingAdvances, "BDT")}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-success">
                      {formatMoney(e.totalPaidSalary, "BDT")}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Salary History & Payments */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Salary Generation &amp; Payment History</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                <th className="px-4 py-3 text-left">Month</th>
                <th className="px-4 py-3 text-left">Employee</th>
                <th className="px-4 py-3 text-right">Gross</th>
                <th className="px-4 py-3 text-right">Advance Deducted</th>
                <th className="px-4 py-3 text-right">Net Payable</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {allSalaryRecords.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-muted-foreground">
                    Click &quot;Generate Month Salary&quot; to prepare payroll.
                  </td>
                </tr>
              ) : (
                allSalaryRecords.map((sr) => (
                  <tr key={sr.id}>
                    <td className="px-4 py-2.5 font-mono">{sr.salaryMonth}</td>
                    <td className="px-4 py-2.5 font-medium">{sr.employeeName}</td>
                    <td className="px-4 py-2.5 text-right font-mono">{formatMoney(sr.grossSalary, "BDT")}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-amber-500">
                      {formatMoney(sr.advanceDeduct, "BDT")}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold">{formatMoney(sr.netPayable, "BDT")}</td>
                    <td className="px-4 py-2.5 text-center">
                      <Badge variant={sr.status === "PAID" ? "success" : "warning"}>{sr.status}</Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {sr.status === "GENERATED" ? (
                        <Button size="sm" onClick={() => handlePaySalary(sr.id)}>Pay Salary</Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">Paid {formatDate(sr.paidDate)}</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {showAddEmp && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold">Add Employee</h3>
            <form onSubmit={handleAddEmp} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={empForm.name}
                  onChange={(e) => setEmpForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Designation</label>
                  <input
                    type="text"
                    value={empForm.designation}
                    onChange={(e) => setEmpForm((f) => ({ ...f, designation: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Phone</label>
                  <input
                    type="text"
                    value={empForm.phone}
                    onChange={(e) => setEmpForm((f) => ({ ...f, phone: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Monthly Base Salary (BDT) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={empForm.baseSalary}
                  onChange={(e) => setEmpForm((f) => ({ ...f, baseSalary: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowAddEmp(false)}>Cancel</Button>
                <Button type="submit" disabled={submitting}>Save Employee</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAdvance && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold">Issue Salary Advance</h3>
            <form onSubmit={handleGiveAdvance} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Employee</label>
                <select
                  value={advForm.employeeId}
                  onChange={(e) => setAdvForm((f) => ({ ...f, employeeId: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                >
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>{e.name} ({e.employeeCode})</option>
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
                    value={advForm.amount}
                    onChange={(e) => setAdvForm((f) => ({ ...f, amount: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Account</label>
                  <select
                    value={advForm.cashAccountId}
                    onChange={(e) => setAdvForm((f) => ({ ...f, cashAccountId: e.target.value }))}
                    className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Notes</label>
                <input
                  type="text"
                  value={advForm.notes}
                  onChange={(e) => setAdvForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full h-10 rounded-lg border border-input bg-background px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowAdvance(false)}>Cancel</Button>
                <Button type="submit" disabled={submitting}>Issue Advance</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
