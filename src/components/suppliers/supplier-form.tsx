"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Save } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export function SupplierForm({ initialData }: { initialData?: any }) {
  const router = useRouter();
  const isEdit = !!initialData?.id;
  const [saving, setSaving] = React.useState(false);

  const [form, setForm] = React.useState({
    name: initialData?.name || "",
    company: initialData?.company || "",
    phone: initialData?.phone || "",
    email: initialData?.email || "",
    address: initialData?.address || "",
    country: initialData?.country || "Bangladesh",
    currency: initialData?.currency || "BDT",
    taxNumber: initialData?.taxNumber || "",
    paymentTerms: String(initialData?.paymentTerms ?? 0),
    creditLimit: String(initialData?.creditLimit ?? 0),
    openingBalance: String(initialData?.openingBalance ?? 0),
    notes: initialData?.notes || "",
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error("Supplier name is required");
      return;
    }
    try {
      setSaving(true);
      const url = isEdit ? `/api/suppliers/${initialData.id}` : "/api/suppliers";
      const method = isEdit ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          paymentTerms: Number(form.paymentTerms) || 0,
          creditLimit: Number(form.creditLimit) || 0,
          openingBalance: Number(form.openingBalance) || 0,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save supplier");
      toast.success(isEdit ? "Supplier updated" : "Supplier created");
      router.push(isEdit ? `/suppliers/${initialData.id}` : `/suppliers/${json.data.id}`);
      router.refresh();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    "w-full h-10 rounded-lg border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring";

  return (
    <div className="max-w-3xl mx-auto space-y-5 animate-fade-in">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild>
          <Link href={isEdit ? `/suppliers/${initialData.id}` : "/suppliers"}>
            <ArrowLeft className="w-4 h-4" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold">{isEdit ? "Edit Supplier" : "Add New Supplier"}</h1>
          <p className="text-sm text-muted-foreground">Configure local (BDT) or China (RMB) supplier details</p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Supplier Profile &amp; Currency</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Supplier Name <span className="text-danger">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Guangzhou Textile Co."
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Company / Mill Name</label>
                <input
                  type="text"
                  value={form.company}
                  onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Country</label>
                <input
                  type="text"
                  value={form.country}
                  onChange={(e) => {
                    const country = e.target.value;
                    setForm((f) => ({
                      ...f,
                      country,
                      currency: country.toLowerCase().includes("china") ? "RMB" : f.currency,
                    }));
                  }}
                  placeholder="Bangladesh / China"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Ledger Currency</label>
                <select
                  value={form.currency}
                  onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}
                  className={inputCls}
                >
                  <option value="BDT">BDT (Bangladeshi Taka)</option>
                  <option value="RMB">RMB (Chinese Yuan)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Phone / WeChat</label>
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Address / Factory Location</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                className={inputCls}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Tax / License #</label>
                <input
                  type="text"
                  value={form.taxNumber}
                  onChange={(e) => setForm((f) => ({ ...f, taxNumber: e.target.value }))}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Payment Terms (Days)</label>
                <input
                  type="number"
                  min="0"
                  value={form.paymentTerms}
                  onChange={(e) => setForm((f) => ({ ...f, paymentTerms: e.target.value }))}
                  className={inputCls}
                />
              </div>
              {!isEdit && (
                <div>
                  <label className="block text-xs font-semibold mb-1">Opening Payable ({form.currency})</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.openingBalance}
                    onChange={(e) => setForm((f) => ({ ...f, openingBalance: e.target.value }))}
                    className={inputCls}
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Notes</label>
              <textarea
                rows={3}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                className="w-full rounded-lg border border-input bg-background p-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" type="button" asChild>
                <Link href={isEdit ? `/suppliers/${initialData.id}` : "/suppliers"}>Cancel</Link>
              </Button>
              <Button type="submit" disabled={saving}>
                <Save className="w-4 h-4 mr-1.5" />
                {saving ? "Saving..." : isEdit ? "Save Changes" : "Create Supplier"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
