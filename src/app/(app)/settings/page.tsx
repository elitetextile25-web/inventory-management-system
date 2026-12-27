import Link from "next/link";

export const metadata = { title: "Settings & Configuration — Business Ledger" };

export default function SettingsPage() {
  const sections = [
    { label: "RMB / BDT Exchange Rates & Accounting Rules", description: "Default exchange rate, FIFO/LIFO batch policy, negative stock & GRN approval rules, Asia/Dhaka timezone", href: "/settings/exchange-rates" },
    { label: "Users, Roles & Permissions", description: "Manage users, roles and module-level server permissions", href: "/settings/users" },
    { label: "Approvals & Rejected Vouchers", description: "Review pending Goods Receipts, Stock Reconciliations & Audit Log", href: "/approvals" },
    { label: "Company Setup & Territories", description: "Company profile and geographic hierarchy (Country -> Division -> District -> Area)", href: "/configuration" },
    { label: "Organization", description: "Business name, address, contact info", href: "/settings/organization" },
    { label: "Store", description: "Store settings, timezone, currency", href: "/settings/store" },
    { label: "Payment Methods & Accounts", description: "Configure cash, bank, mobile banking accounts", href: "/settings/payment-methods" },
    { label: "Tax Settings", description: "VAT/tax rates and configuration", href: "/settings/tax" },
    { label: "Expense Categories", description: "Manage expense category list (Rent, Salary, Utilities, etc.)", href: "/settings/expense-categories" },
    { label: "Barcode Settings", description: "Label format, barcode type", href: "/settings/barcodes" },
    { label: "Document Sequences", description: "Invoice, PO, GRN, Memo number prefixes", href: "/settings/sequences" },
    { label: "Backup & Recovery", description: "Automated backups and restore", href: "/settings/backup" },
    { label: "Audit Log Settings", description: "Log retention and access control", href: "/settings/audit" },
  ];

  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold">Settings &amp; Configuration</h1>
        <p className="text-sm text-muted-foreground">Manage organization, RMB/BDT rates, permissions, and approval rules</p>
      </div>
      <div className="space-y-2">
        {sections.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="flex items-center justify-between p-4 rounded-xl border border-border bg-card hover:border-primary/50 hover:bg-primary/5 transition-all group"
          >
            <div>
              <p className="font-semibold text-sm text-foreground group-hover:text-primary transition-colors">{s.label}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{s.description}</p>
            </div>
            <svg className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
          </Link>
        ))}
      </div>
    </div>
  );
}
