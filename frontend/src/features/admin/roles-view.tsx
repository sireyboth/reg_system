"use client";

import { Fragment, useMemo, useState, type FormEvent } from "react";
import { Eye, Pencil, Plus, ShieldCheck, Trash } from "@/components/icons";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmationDialog,
  DataTable,
  EmptyState,
  Input,
  Modal,
  PageContainer,
  PageHeader,
  RowActions,
  useToast,
  type DataTableColumn,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { adminApi, type PermissionCatalog, type Role, type RoleInput } from "./api";

/** Every action in config/permissions.php, in column order. A menu without one shows "–". */
const ACTION_ORDER = ["view", "create", "update", "delete", "import", "export"];

export function RolesView() {
  const { can } = useAuth();
  const toast = useToast();
  const [editing, setEditing] = useState<Role | "new" | null>(null);
  const [deleting, setDeleting] = useState<Role | null>(null);

  const roles = useRequest((signal) => adminApi.listRoles(signal), "roles");
  const catalog = useRequest((signal) => adminApi.permissionCatalog(signal), "catalog");
  const totalKeys = catalog.data?.menus.reduce((n, m) => n + m.actions.length, 0);

  const canUpdate = can("roles.update");
  const canDelete = can("roles.delete");

  const columns: DataTableColumn<Role>[] = [
    {
      key: "name",
      header: "Role",
      cell: (row) => (
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-medium">
            {row.name}
            {row.is_super && <Badge tone="primary">Full access</Badge>}
          </p>
          {row.description && <p className="truncate text-xs text-fg-muted">{row.description}</p>}
        </div>
      ),
    },
    {
      key: "menus",
      header: "Menus",
      hideBelow: "md",
      cell: (row) => <MenuSummary role={row} catalog={catalog.data} />,
    },
    {
      key: "permissions",
      header: "Permissions",
      align: "right",
      hideBelow: "sm",
      cell: (row) => (
        <span className="text-fg-muted">
          {row.permissions.length}
          {totalKeys ? ` / ${totalKeys}` : ""}
        </span>
      ),
    },
    { key: "users_count", header: "Users", align: "right", cell: (row) => <span className="text-fg-muted">{row.users_count ?? 0}</span> },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      cell: (row) => {
        const readOnly = row.is_super || !canUpdate;
        return (
          <RowActions
            subject={row.name}
            actions={[
              { id: "open", label: readOnly ? "View permissions" : "Edit role", icon: readOnly ? Eye : Pencil, onSelect: () => setEditing(row) },
              { id: "delete", label: "Delete role", icon: Trash, danger: true, hidden: !canDelete || row.is_super, onSelect: () => setDeleting(row) },
            ]}
          />
        );
      },
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title="Roles & Permissions"
        description="What each role can open and do."
        actions={
          can("roles.create") && (
            <Button leftIcon={Plus} onClick={() => setEditing("new")} disabled={!catalog.data}>
              New role
            </Button>
          )
        }
      />

      <Card flush>
        <DataTable
          caption="Roles"
          columns={columns}
          rows={roles.data}
          getRowId={(row) => row.id}
          loading={roles.loading}
          error={roles.error ?? catalog.error}
          onRetry={() => {
            roles.refetch();
            catalog.refetch();
          }}
          empty={<EmptyState compact icon={ShieldCheck} title="No roles yet" />}
        />
      </Card>

      {editing && catalog.data && (
        <RoleFormModal
          role={editing === "new" ? null : editing}
          catalog={catalog.data}
          readOnly={editing !== "new" && (editing.is_super || !canUpdate)}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            toast.success(editing === "new" ? "Role created" : "Role updated", { description: saved.name });
            roles.refetch();
          }}
        />
      )}

      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await adminApi.deleteRole(deleting.id);
          toast.success("Role deleted", { description: deleting.name });
          roles.refetch();
        }}
        title="Delete role?"
        description={
          deleting
            ? `${deleting.users_count ?? 0} user(s) will lose the menus granted by “${deleting.name}”. This cannot be undone.`
            : undefined
        }
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        tone="danger"
      />
    </PageContainer>
  );
}

function MenuSummary({ role, catalog }: { role: Role; catalog: PermissionCatalog | undefined }) {
  if (!catalog) return null;
  const menus = catalog.menus.filter((m) => role.permissions.includes(`${m.key}.view`));
  if (menus.length === 0) return <span className="text-xs text-fg-subtle">No menus</span>;
  const shown = menus.slice(0, 4);
  return (
    <div className="flex flex-wrap gap-1">
      {shown.map((m) => (
        <Badge key={m.key}>{m.label}</Badge>
      ))}
      {menus.length > shown.length && <Badge tone="info">+{menus.length - shown.length}</Badge>}
    </div>
  );
}

function RoleFormModal({
  role,
  catalog,
  readOnly,
  onClose,
  onSaved,
}: {
  role: Role | null;
  catalog: PermissionCatalog;
  readOnly: boolean;
  onClose: () => void;
  onSaved: (role: Role) => void;
}) {
  const { user: me } = useAuth();
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [granted, setGranted] = useState<Set<string>>(() => new Set(role?.permissions ?? []));
  const [errors, setErrors] = useState<{ name?: string; permissions?: string }>({});

  // A non-super admin can only grant what they hold themselves (the API rejects anything else).
  const original = useMemo(() => new Set(role?.permissions ?? []), [role]);
  const grantable = (key: string) => !!me?.is_super || !!me?.permissions?.includes(key) || original.has(key);

  const groups = useMemo(() => {
    const map = new Map<string, PermissionCatalog["menus"]>();
    for (const menu of catalog.menus) map.set(menu.group, [...(map.get(menu.group) ?? []), menu]);
    return [...map.entries()];
  }, [catalog]);

  /** "view" is the gate to a menu: other actions require it, and removing it removes them. */
  const toggle = (menu: string, action: string, checked: boolean) =>
    setGranted((prev) => {
      const next = new Set(prev);
      const key = `${menu}.${action}`;
      if (checked) {
        next.add(key);
        if (action !== "view") next.add(`${menu}.view`);
      } else {
        next.delete(key);
        if (action === "view") ACTION_ORDER.forEach((a) => next.delete(`${menu}.${a}`));
      }
      return next;
    });

  const toggleMenu = (menu: PermissionCatalog["menus"][number], checked: boolean) =>
    setGranted((prev) => {
      const next = new Set(prev);
      for (const action of menu.actions) {
        const key = `${menu.key}.${action}`;
        if (checked && grantable(key)) next.add(key);
        else if (!checked) next.delete(key);
      }
      return next;
    });

  const { run, pending, error } = useAsyncAction(
    async () => {
      const input: RoleInput = { name: name.trim(), description: description.trim(), permissions: [...granted] };
      const res = role ? await adminApi.updateRole(role.id, input) : await adminApi.createRole(input);
      return res.data;
    },
    {
      onSuccess: onSaved,
      onError: (err) => {
        if (err instanceof ApiError && err.isValidation) {
          setErrors({ name: err.fieldError("name"), permissions: err.fieldError("permissions") });
        }
      },
    },
  );

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setErrors({ name: "Enter a role name." });
      return;
    }
    setErrors({});
    void run();
  };

  const formError =
    error && !(error instanceof ApiError && error.isValidation && Object.keys(error.errors).length > 0) ? getErrorMessage(error) : null;
  const locked = readOnly || pending;

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      dismissible={!pending}
      title={role ? (readOnly ? role.name : "Edit role") : "New role"}
      description={
        role?.is_super
          ? "The administrator role always has every permission, including menus added later."
          : "Tick the menus this role can open, and what it may do in each."
      }
      footer={
        readOnly ? (
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" form="role-form" loading={pending} loadingText="Saving…">
              {role ? "Save changes" : "Create role"}
            </Button>
          </>
        )
      }
    >
      <form id="role-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {formError}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Name" required value={name} onChange={(e) => setName(e.target.value)} error={errors.name} disabled={locked} />
          <Input label="Description" value={description} onChange={(e) => setDescription(e.target.value)} disabled={locked} />
        </div>

        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="dt-stack w-full text-sm sm:min-w-[640px]">
            <caption className="sr-only">Menu permissions</caption>
            <thead>
              <tr className="border-b border-border bg-surface-muted text-left text-xs text-fg-muted">
                <th scope="col" data-plain className="px-4 py-2.5 font-medium">
                  Menu
                </th>
                {ACTION_ORDER.map((action) => (
                  <th key={action} scope="col" data-plain className="w-20 px-2 py-2.5 text-center font-medium">
                    {catalog.action_labels[action] ?? action}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map(([group, menus]) => (
                <Fragment key={group}>
                  <tr>
                    <th colSpan={ACTION_ORDER.length + 1} scope="colgroup" className="sm:px-4 sm:pb-1 sm:pt-3 text-left text-xs font-medium text-fg-subtle">
                      {group}
                    </th>
                  </tr>
                  {menus.map((menu) => {
                    const keys = menu.actions.map((a) => `${menu.key}.${a}`);
                    const count = keys.filter((k) => granted.has(k) || !!role?.is_super).length;
                    return (
                      <tr key={menu.key} className="border-t border-border/60">
                        <td className="px-4 py-2">
                          <Checkbox
                            label={menu.label}
                            checked={count === keys.length}
                            indeterminate={count > 0 && count < keys.length}
                            onCheckedChange={(checked) => toggleMenu(menu, checked)}
                            disabled={locked}
                          />
                        </td>
                        {ACTION_ORDER.map((action) => {
                          const key = `${menu.key}.${action}`;
                          const exists = menu.actions.includes(action);
                          return (
                            <td key={action} data-label={exists ? catalog.action_labels[action] ?? action : undefined} className={cn("px-2 py-2", !exists && "dt-skip text-center text-fg-subtle")}>
                              {exists ? (
                                <div className="flex justify-center">
                                  <Checkbox
                                    checked={!!role?.is_super || granted.has(key)}
                                    onCheckedChange={(checked) => toggle(menu.key, action, checked)}
                                    disabled={locked || (!granted.has(key) && !grantable(key))}
                                    className="[&>button]:mt-0"
                                  />
                                  <span className="sr-only">
                                    {catalog.action_labels[action]} {menu.label}
                                  </span>
                                </div>
                              ) : (
                                <span aria-hidden="true">–</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {errors.permissions && <p className="text-xs text-danger">{errors.permissions}</p>}
      </form>
    </Modal>
  );
}
