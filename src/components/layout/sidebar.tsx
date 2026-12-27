"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Receipt,
  Users,
  Truck,
  RotateCcw,
  Wallet,
  TrendingUp,
  Settings,
  FileText,
  BarChart2,
  ChevronLeft,
  ChevronRight,
  Store,
  LogOut,
  ClipboardList,
  DollarSign,
  Activity,
  Layers,
  MapPin,
  Warehouse,
  ArrowLeftRight,
  Building2,
  Ship,
  Calculator,
  PackageCheck,
  Landmark,
  ClipboardCheck,
  PiggyBank,
  UserCheck,
  CheckSquare,
  FileSpreadsheet,
} from "lucide-react";
import { Scissors } from "@/components/ui/fabric-icons";
import { signOut } from "next-auth/react";

const NAV_ITEMS = [
  {
    group: "Overview",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { label: "Clients & Customers", href: "/customers", icon: Users },
      { label: "Suppliers & China Ledger", href: "/suppliers", icon: Truck },
      { label: "Products & Pricing", href: "/products", icon: Package },
    ],
  },
  {
    group: "Imports & Purchasing",
    items: [
      { label: "Purchase Orders", href: "/purchases", icon: ShoppingCart },
      { label: "Import Orders & Shipments", href: "/shipments", icon: Ship },
      { label: "Shipment Costing", href: "/shipment-costing", icon: Calculator },
      { label: "Goods Receiving (GRN)", href: "/goods-receipts", icon: PackageCheck },
    ],
  },
  {
    group: "Stock & Warehouses",
    items: [
      { label: "Stock Management", href: "/inventory", icon: Layers },
      { label: "Batch / Lot Stock", href: "/batches", icon: ClipboardList },
      { label: "Daily Stock Reconciliation", href: "/reconciliations", icon: ClipboardCheck },
      { label: "Storage Locations", href: "/store-management/storage-locations", icon: Warehouse },
      { label: "Stock Transfers", href: "/store-management/transfers", icon: ArrowLeftRight },
    ],
  },
  {
    group: "Sales & Memos",
    items: [
      { label: "Sales & Customer Bills", href: "/sales", icon: Receipt },
      { label: "Memo Entry", href: "/memos", icon: FileText },
      { label: "Counter POS", href: "/pos", icon: Store },
      { label: "Returns", href: "/returns", icon: RotateCcw },
    ],
  },
  {
    group: "Accounts & Finance",
    items: [
      { label: "Accounts & Transactions", href: "/accounts", icon: Landmark },
      { label: "Supplier & Customer Dues", href: "/dues", icon: DollarSign },
      { label: "Office Expenses", href: "/expenses", icon: Wallet },
      { label: "Capital & Business Funds", href: "/capital", icon: PiggyBank },
      { label: "Employees & Salary", href: "/employees", icon: UserCheck },
    ],
  },
  {
    group: "Reports & Governance",
    items: [
      { label: "Ledgers & Reports", href: "/reports/ledgers", icon: FileSpreadsheet },
      { label: "All Standard Reports", href: "/reports", icon: BarChart2 },
      { label: "Profit & Loss", href: "/reports/profit-loss", icon: TrendingUp },
      { label: "Users, Roles & Approvals", href: "/approvals", icon: CheckSquare },
      { label: "Audit Log", href: "/audit", icon: Activity },
    ],
  },
  {
    group: "Configuration",
    items: [
      {
        label: "Company Setup",
        href: "/configuration",
        icon: Building2,
        subItems: [{ label: "Shop Locations", href: "/locations", icon: MapPin }],
      },
      { label: "Settings & RMB Rate", href: "/settings", icon: Settings },
    ],
  },
];

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
  organizationName?: string;
}

export function Sidebar({ collapsed, onToggle, organizationName }: SidebarProps) {
  const pathname = usePathname();
  const [companyName, setCompanyName] = React.useState(organizationName || "EliteTex Fabric");

  React.useEffect(() => {
    if (organizationName) {
      setCompanyName(organizationName);
      try {
        localStorage.setItem("company_name", organizationName);
      } catch {}
    } else {
      try {
        const cached = localStorage.getItem("company_name");
        if (cached) setCompanyName(cached);
      } catch {}
    }

    fetch("/api/settings/organization")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.name) {
          setCompanyName(data.name);
          try {
            localStorage.setItem("company_name", data.name);
          } catch {}
        }
      })
      .catch(() => {});

    const handleUpdate = (e: any) => {
      const newName = e.detail?.name;
      if (newName) {
        setCompanyName(newName);
        try {
          localStorage.setItem("company_name", newName);
        } catch {}
      }
    };

    window.addEventListener("company-name-updated", handleUpdate);
    return () => window.removeEventListener("company-name-updated", handleUpdate);
  }, [organizationName]);

  const isActive = (href: string) => {
    if (href === "/dashboard") return pathname === "/dashboard";
    if (href === "/reports") return pathname === "/reports";
    return pathname === href || pathname.startsWith(href + "/");
  };

  return (
    <aside
      className={cn(
        "fixed left-0 top-0 h-full z-40 flex flex-col bg-card border-r border-border transition-sidebar",
        collapsed ? "w-[68px]" : "w-[260px]"
      )}
    >
      {/* Logo */}
      <div
        className={cn(
          "flex items-center h-[60px] border-b border-border px-4 shrink-0",
          collapsed ? "justify-center" : "justify-between"
        )}
      >
        {!collapsed && (
          <div className="flex items-center gap-2 overflow-hidden flex-1 mr-2">
            <div className="w-8 h-8 rounded-lg kpi-gradient-purple flex items-center justify-center shadow-sm shrink-0">
              <Scissors className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-foreground leading-tight truncate" title={companyName}>
                {companyName}
              </p>
              <p className="text-[10px] text-muted-foreground leading-tight font-medium truncate">
                Business Ledger &amp; ERP
              </p>
            </div>
          </div>
        )}
        {collapsed && (
          <div
            className="w-8 h-8 rounded-lg kpi-gradient-purple flex items-center justify-center shadow-sm"
            title={companyName}
          >
            <Scissors className="w-4 h-4 text-white" />
          </div>
        )}
        <button
          onClick={onToggle}
          className={cn(
            "hidden lg:flex items-center justify-center w-6 h-6 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors",
            collapsed && "hidden"
          )}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5 scrollbar-thin">
        {NAV_ITEMS.map((group) => (
          <div key={group.group} className="mb-1">
            {!collapsed && (
              <p className="px-2 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60">
                {group.group}
              </p>
            )}
            {collapsed && <div className="h-2" />}
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);
              const hasSubItems = "subItems" in item && item.subItems && item.subItems.length > 0;

              return (
                <div key={item.href}>
                  <Link
                    href={item.href}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-all duration-150",
                      "hover:bg-muted",
                      active ? "bg-primary/10 text-primary" : "text-foreground/70 hover:text-foreground",
                      collapsed && "justify-center px-2"
                    )}
                  >
                    <Icon className={cn("w-4 h-4 shrink-0", active && "text-primary")} />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </Link>

                  {!collapsed && hasSubItems && (
                    <div className="ml-4 mt-0.5 border-l border-border pl-3 space-y-0.5">
                      {(item as any).subItems.map((sub: { label: string; href: string; icon: any }) => {
                        const SubIcon = sub.icon;
                        const subActive = pathname === sub.href || pathname.startsWith(sub.href + "/");
                        return (
                          <Link
                            key={sub.href}
                            href={sub.href}
                            className={cn(
                              "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all duration-150",
                              "hover:bg-muted",
                              subActive ? "bg-primary/10 text-primary" : "text-foreground/60 hover:text-foreground"
                            )}
                          >
                            <SubIcon className={cn("w-3.5 h-3.5 shrink-0", subActive && "text-primary")} />
                            <span className="truncate">{sub.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className={cn("border-t border-border p-2 space-y-1", collapsed && "px-1")}>
        <button
          className={cn(
            "flex items-center gap-2.5 w-full rounded-lg px-2.5 py-2 text-sm font-medium text-muted-foreground hover:text-danger hover:bg-danger/10 transition-all duration-150",
            collapsed && "justify-center px-2"
          )}
          onClick={() => signOut({ callbackUrl: "/login" })}
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span>Sign Out</span>}
        </button>
      </div>

      {collapsed && (
        <button
          onClick={onToggle}
          className="absolute -right-3 top-20 w-6 h-6 rounded-full bg-card border border-border shadow-card flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors hidden lg:flex"
        >
          <ChevronRight className="w-3 h-3" />
        </button>
      )}
    </aside>
  );
}
