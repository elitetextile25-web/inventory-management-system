# Business Ledger & Accounting Software

Full-stack Business Ledger, Import Costing, Batch Inventory, and Dual-Currency (RMB / BDT) Accounting ERP built with Next.js App Router, React, TypeScript, Tailwind CSS, Prisma ORM, Supabase PostgreSQL, and NextAuth.

## Implemented Modules
1. **Dashboard**: Real database KPIs (Customer Market Due, Supplier RMB & BDT Payables, Available Stock Qty & Landed Value, In-Transit Qty, Pending GRNs/Approvals, Today's Sales vs Collections, Today's Expenses, Period Gross/Net Profit gated by RBAC).
2. **Clients & Customers**: CRUD, Archive/Restore (protects customers with linked transactions), Customer Ledger, Market Due view, and One-Click Market Due Summary (CSV/Print).
3. **Suppliers & China RMB Ledger**: Local (BDT) and China (RMB) suppliers, historical RMB->BDT snapshots, and remaining payables in both RMB and indicative BDT.
4. **Products & Price Management**: Unique product codes/SKUs, categories, units, active/archived status, and `ProductPriceHistory` separate from batch landed costs.
5. **Import Orders & Shipments**: Independent tracking for Ordered, Shipped by Supplier, In-Transit, and Warehouse-Received quantities with partial shipment support.
6. **Shipment Costing (Sea / Air)**: Sea/Ship and Air/Plane freight, customs duty, clearance fees, and other import costs allocated by Value, Quantity, or Weight with largest-remainder rounding reconciliation.
7. **Stock Management**: Traceable `StockMovement` ledger, low-stock alerts, configurable negative-stock rule (default OFF), and audited Stock Adjustments.
8. **Batch / Lot-Wise Stock**: Every confirmed GRN creates an `InventoryBatch` retaining PO, shipment, currency rate snapshot, and landed cost; sales allocate via FIFO (or LIFO) and compute exact batch COGS.
9. **Dual Currency (RMB & BDT)**: Default rate config + transaction-level rate snapshots preserved permanently on historical bills, batches, and supplier payments.
10. **Purchase Orders, Goods Receiving & Sales**: Idempotency keys, GRN approval workflow (only confirmed GRNs increase available stock), batch-linked sales invoices, and controlled invoice void/reversals.
11. **Accounts & Fund Transfers**: Configurable Account Heads, Cash/Bank/MFS accounts, Received/Payment posting, non-P&L Fund Transfers, Account Statements, and controlled reversal entries.
12. **Supplier & Customer Due Management**: Aging buckets (0-30, 31-60, 61-90, 90+ days) and China RMB payable ledger.
13. **Daily Stock Reconciliation**: Opening + Received - Sold +/- Adjusted vs Physical Count, mandatory discrepancy reasons, approval queue, and traceable post-approval adjustments.
14. **Office Expenses & Daily Expense Report**: Daily/Monthly/Yearly expense summaries linked to cash/bank transactions.
15. **Profit & Loss Reporting**: Product-wise landed cost & profit, batch COGS, Net Revenue net of returns, and RBAC-protected access (`profit_loss.view`).
16. **Capital, Business Funds & Loans**: Opening/additional capital, partner withdrawals, stock value vs market receivables vs cash/bank balances, and Loan Ledger.
17. **Memo Entry**: Draft/Confirmed/Cancelled memos with PDF print and idempotent one-click conversion to Sales Invoice.
18. **Employees & Salary**: Employee roster, salary advances, monthly salary generation (duplicate payment prevented), and Employee Top Ledger.
19. **All Ledgers & Management Reports**: Client/Supplier/Employee top ledgers, Receipts & Payments, Revenue/Balance, Stock & Shipment reports.
20. **Users, Approvals & Role-Based Security**: Server-side `requirePermission` guards across API routes, 8-action Role Permission matrix, Approvals Inbox, and immutable Audit Log.
21. **Settings & Configuration**: Organization profile, `Asia/Dhaka` timezone default, RMB/BDT exchange rate history, batch/allocation rules, expense categories, and document sequences.
22. **Explicit Scope Compliance**: Zero Projects module or project-based workflows anywhere in the codebase.

## Setup & Database Migration
```bash
cd inventory-app
cp .env.example .env
# Fill DATABASE_URL, DIRECT_URL, AUTH_SECRET, NEXTAUTH_SECRET
npm install
npx prisma db push
npx prisma db seed
npm run dev
```

## Verification & Deployment
```bash
npx tsc --noEmit
npm test
npm run build
```
Netlify auto-deploys from `main` using `netlify.toml` (`prisma generate && next build`). Ensure `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `NEXTAUTH_SECRET`, and `NEXTAUTH_URL` are configured in Netlify Environment Variables.
