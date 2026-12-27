"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Users, Plus, ShieldCheck, UserCog, ToggleLeft, ToggleRight, Save } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

export default function UsersSettingsPage() {
  const [loading, setLoading] = React.useState(true);
  const [users, setUsers] = React.useState<any[]>([]);
  const [roles, setRoles] = React.useState<any[]>([]);
  const [permissions, setPermissions] = React.useState<any[]>([]);
  const [showAdd, setShowAdd] = React.useState(false);
  const [showNewRole, setShowNewRole] = React.useState(false);
  const [editingRole, setEditingRole] = React.useState<any>(null);
  const [selectedPermIds, setSelectedPermIds] = React.useState<Set<string>>(new Set());
  const [saving, setSaving] = React.useState(false);

  const [newUser, setNewUser] = React.useState({
    name: "",
    email: "",
    password: "",
    roleId: "",
  });

  const [newRole, setNewRole] = React.useState({ name: "", description: "" });

  const fetchData = React.useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/settings/users");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load users & roles");
      setUsers(data.users || []);
      setRoles(data.roles || []);
      setPermissions(data.permissions || []);
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleCreateUser = async () => {
    if (!newUser.name || !newUser.email || !newUser.password) {
      toast.error("All fields are required");
      return;
    }
    try {
      setSaving(true);
      const res = await fetch("/api/settings/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CREATE_USER",
          name: newUser.name,
          email: newUser.email,
          password: newUser.password,
          roleIds: newUser.roleId ? [newUser.roleId] : [],
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create user");
      toast.success("User created successfully!");
      setNewUser({ name: "", email: "", password: "", roleId: "" });
      setShowAdd(false);
      fetchData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleAssignRole = async (userId: string, roleId: string) => {
    try {
      const res = await fetch("/api/settings/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ASSIGN_ROLE", userId, roleIds: roleId ? [roleId] : [] }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to assign role");
      toast.success("Role assigned");
      fetchData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleToggleActive = async (userId: string, isActive: boolean) => {
    try {
      const res = await fetch("/api/settings/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "TOGGLE_ACTIVE", userId, isActive: !isActive }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update status");
      toast.success(`User ${isActive ? "deactivated" : "activated"}`);
      fetchData();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleCreateRole = async () => {
    if (!newRole.name.trim()) return;
    try {
      setSaving(true);
      const res = await fetch("/api/settings/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "CREATE_ROLE", ...newRole }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to create role");
      toast.success("Role created");
      setNewRole({ name: "", description: "" });
      setShowNewRole(false);
      fetchData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openPermissionMatrix = (role: any) => {
    setEditingRole(role);
    setSelectedPermIds(new Set((role.rolePermissions || []).map((rp: any) => rp.permissionId)));
  };

  const savePermissions = async () => {
    if (!editingRole) return;
    try {
      setSaving(true);
      const res = await fetch("/api/settings/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_ROLE_PERMISSIONS",
          roleId: editingRole.id,
          permissionIds: Array.from(selectedPermIds),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to update permissions");
      toast.success(`Updated permissions for ${editingRole.name}`);
      setEditingRole(null);
      fetchData();
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  // Group permissions by module for matrix display
  const permsByModule = React.useMemo(() => {
    const map: Record<string, any[]> = {};
    for (const p of permissions) {
      if (!map[p.module]) map[p.module] = [];
      map[p.module].push(p);
    }
    return map;
  }, [permissions]);

  const inputClass =
    "w-full h-10 rounded-lg border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring transition-colors";

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto animate-fade-in pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/settings" title="Back to settings">
              <ArrowLeft className="w-5 h-5" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Users className="w-6 h-6 text-primary" />
              Users, Roles &amp; Permissions Matrix
            </h1>
            <p className="text-sm text-muted-foreground">
              Server-enforced RBAC with least-privilege defaults across all modules
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowNewRole((v) => !v)}>
            <ShieldCheck className="w-4 h-4 mr-1" /> Add Role
          </Button>
          <Button size="sm" onClick={() => setShowAdd((v) => !v)}>
            <Plus className="w-4 h-4 mr-1" /> Add User
          </Button>
        </div>
      </div>

      {showAdd && (
        <Card className="border-primary/30">
          <CardHeader><CardTitle className="text-base">New User (Least Privilege Default)</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                placeholder="Full Name *"
                value={newUser.name}
                onChange={(e) => setNewUser((p) => ({ ...p, name: e.target.value }))}
                className={inputClass}
              />
              <input
                type="email"
                placeholder="Email *"
                value={newUser.email}
                onChange={(e) => setNewUser((p) => ({ ...p, email: e.target.value }))}
                className={inputClass}
              />
              <input
                type="password"
                placeholder="Password (min 6) *"
                value={newUser.password}
                onChange={(e) => setNewUser((p) => ({ ...p, password: e.target.value }))}
                className={inputClass}
              />
              <select
                value={newUser.roleId}
                onChange={(e) => setNewUser((p) => ({ ...p, roleId: e.target.value }))}
                className={inputClass}
              >
                <option value="">-- Assign Role (Default Staff) --</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setShowAdd(false)}>Cancel</Button>
              <Button size="sm" onClick={handleCreateUser} disabled={saving}>Create User</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {showNewRole && (
        <Card className="border-purple-500/30">
          <CardHeader><CardTitle className="text-base">Create Custom Role</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Role Name (e.g. Accountant, Warehouse Staff)"
                value={newRole.name}
                onChange={(e) => setNewRole((r) => ({ ...r, name: e.target.value }))}
                className={inputClass}
              />
              <input
                type="text"
                placeholder="Description"
                value={newRole.description}
                onChange={(e) => setNewRole((r) => ({ ...r, description: e.target.value }))}
                className={inputClass}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setShowNewRole(false)}>Cancel</Button>
              <Button size="sm" onClick={handleCreateRole} disabled={saving}>Save Role</Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <UserCog className="w-4 h-4 text-muted-foreground" />
            Users &amp; Role Assignment ({users.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-border">
          {users.map((user) => {
            const currentRoleId = user.userRoles?.[0]?.role?.id || "";
            return (
              <div key={user.id} className="flex flex-wrap items-center justify-between py-3 gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold">{user.name}</p>
                    {!user.isActive && <Badge variant="danger">Inactive</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">{user.email}</p>
                </div>
                <div className="flex items-center gap-3">
                  <select
                    value={currentRoleId}
                    onChange={(e) => handleAssignRole(user.id, e.target.value)}
                    className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs"
                  >
                    <option value="">No Role</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                  <button
                    onClick={() => handleToggleActive(user.id, user.isActive)}
                    className="text-muted-foreground hover:text-foreground"
                    title={user.isActive ? "Deactivate user" : "Activate user"}
                  >
                    {user.isActive ? (
                      <ToggleRight className="w-6 h-6 text-emerald-500" />
                    ) : (
                      <ToggleLeft className="w-6 h-6" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-muted-foreground" />
            Roles &amp; Permission Configuration ({roles.length})
          </CardTitle>
          <CardDescription>Click &quot;Configure Permissions&quot; to toggle view/create/edit/approve/reject/export/reverse</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {roles.map((role) => (
            <div key={role.id} className="p-4 rounded-xl border border-border bg-muted/20 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold">{role.name}</p>
                  {role.isSystem && <Badge variant="outline" className="text-[10px]">System</Badge>}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">{role.description || "Custom role"}</p>
                <p className="text-[11px] text-primary mt-1 font-mono">
                  {role.rolePermissions?.length || 0} permission(s) granted
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => openPermissionMatrix(role)}>
                Configure Permissions
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      {editingRole && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-4xl max-h-[85vh] flex flex-col shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <div>
                <h3 className="text-lg font-bold">Permission Matrix — {editingRole.name}</h3>
                <p className="text-xs text-muted-foreground">Enforced server-side across all API endpoints</p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditingRole(null)}>Cancel</Button>
                <Button size="sm" onClick={savePermissions} disabled={saving}>
                  <Save className="w-4 h-4 mr-1" /> Save Permissions
                </Button>
              </div>
            </div>
            <div className="overflow-y-auto p-6">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground uppercase">
                    <th className="py-2 text-left">Module</th>
                    <th className="py-2 text-left">Allowed Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {Object.entries(permsByModule).map(([mod, list]) => (
                    <tr key={mod}>
                      <td className="py-2.5 font-semibold capitalize whitespace-nowrap pr-4">
                        {mod.replace(/_/g, " ")}
                      </td>
                      <td className="py-2.5">
                        <div className="flex flex-wrap gap-3">
                          {list.map((perm) => {
                            const actionName = perm.code.split(".")[1];
                            const checked = selectedPermIds.has(perm.id);
                            return (
                              <label key={perm.id} className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    setSelectedPermIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(perm.id)) next.delete(perm.id);
                                      else next.add(perm.id);
                                      return next;
                                    });
                                  }}
                                />
                                <span>{actionName}</span>
                              </label>
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
