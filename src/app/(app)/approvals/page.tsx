"use client";

import * as React from "react";
import { CheckSquare, CheckCircle2, XCircle, Activity } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import { toast } from "sonner";

export default function ApprovalsPage() {
  const [requests, setRequests] = React.useState<any[]>([]);
  const [logs, setLogs] = React.useState<any[]>([]);
  const [statusFilter, setStatusFilter] = React.useState<"PENDING" | "REJECTED" | "APPROVED" | "ALL">("PENDING");
  const [loading, setLoading] = React.useState(true);

  const loadAll = React.useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/approvals?status=${statusFilter}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load approvals");
      setRequests(json.requests || []);
      setLogs(json.logs || []);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleDecision = async (req: any, decision: "APPROVE" | "REJECT") => {
    try {
      const endpoint =
        req.entityType === "GRN"
          ? `/api/goods-receipts/${req.entityId}`
          : req.entityType === "RECONCILIATION"
          ? `/api/reconciliations/${req.entityId}`
          : null;

      if (!endpoint) {
        toast.info("Open the originating module to review this item.");
        return;
      }

      const action =
        req.entityType === "GRN"
          ? decision === "APPROVE"
            ? "CONFIRM"
            : "REJECT"
          : decision;

      const reason = decision === "REJECT" ? prompt("Enter rejection reason:") || "Rejected" : undefined;

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Decision failed");
      toast.success(decision === "APPROVE" ? "Approved & posted!" : "Rejected");
      loadAll();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <CheckSquare className="w-6 h-6 text-primary" />
            Approvals Inbox &amp; Rejected Vouchers
          </h1>
          <p className="text-sm text-muted-foreground">
            Approve or reject Goods Receipts, Stock Reconciliations, and high-impact postings
          </p>
        </div>
        <div className="flex gap-2">
          {(["PENDING", "REJECTED", "APPROVED", "ALL"] as const).map((s) => (
            <Button key={s} size="sm" variant={statusFilter === s ? "default" : "outline"} onClick={() => setStatusFilter(s)}>
              {s}
            </Button>
          ))}
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Approval Queue ({requests.length})</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-xs uppercase text-muted-foreground">
                <th className="px-4 py-3 text-left">Type / Ref</th>
                <th className="px-4 py-3 text-left">Summary</th>
                <th className="px-4 py-3 text-left">Requested</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted-foreground">Loading...</td>
                </tr>
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted-foreground">No {statusFilter.toLowerCase()} approval requests.</td>
                </tr>
              ) : (
                requests.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3">
                      <Badge variant="outline" className="text-[10px] mb-1">{r.entityType}</Badge>
                      <div className="font-mono font-semibold text-xs">{r.reference}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div>{r.summary}</div>
                      {r.reviewNote && <div className="text-xs text-muted-foreground mt-0.5">Note: {r.reviewNote}</div>}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{formatDate(r.requestedAt)}</td>
                    <td className="px-4 py-3 text-center">
                      <Badge
                        variant={r.status === "APPROVED" ? "success" : r.status === "REJECTED" ? "danger" : "warning"}
                      >
                        {r.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {r.status === "PENDING" && (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" onClick={() => handleDecision(r, "APPROVE")}>
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Approve
                          </Button>
                          <Button size="sm" variant="outline" className="text-danger" onClick={() => handleDecision(r, "REJECT")}>
                            <XCircle className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Activity className="w-4 h-4 text-primary" /> Recent Governance &amp; Activity Log
          </CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/40 uppercase text-muted-foreground">
                <th className="px-4 py-2.5 text-left">When</th>
                <th className="px-4 py-2.5 text-left">Actor</th>
                <th className="px-4 py-2.5 text-left">Action</th>
                <th className="px-4 py-2.5 text-left">Entity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2 text-muted-foreground">{formatDate(l.createdAt)}</td>
                  <td className="px-4 py-2 font-medium">{l.actor?.name || l.actorId || "System"}</td>
                  <td className="px-4 py-2 font-mono">{l.action}</td>
                  <td className="px-4 py-2 text-muted-foreground">{l.entityType}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
