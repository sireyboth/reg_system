"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { History, Pencil, Trash, UserPlus, Users } from "@/components/icons";
import {
  Avatar,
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
  Pagination,
  PasswordInput,
  RowActions,
  SearchInput,
  Switch,
  useToast,
  type DataTableColumn,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { useLookups } from "@/features/students/shared";
import { adminApi, type AdminUser, type UserInput } from "./api";

const PAGE_SIZE = 10;

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function UsersView() {
  const { user: me, can } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<AdminUser | "new" | null>(null);
  const [deleting, setDeleting] = useState<AdminUser | null>(null);

  const query = { search, page, per_page: PAGE_SIZE };
  const { data, loading, error, refetch } = useRequest((signal) => adminApi.listUsers(query, signal), query);

  const canUpdate = can("users.update");
  const canDelete = can("users.delete");
  // What this person did, in the audit log (filtered to them).
  const canViewHistory = can("audit-log.view");
  const router = useRouter();
  // A non-super admin cannot change an administrator account (enforced by the API as well).
  const manageable = (row: AdminUser) => !row.is_super || !!me?.is_super;

  const columns: DataTableColumn<AdminUser>[] = [
    {
      key: "name",
      header: "User",
      cell: (row) => (
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={row.name} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-medium">{row.name}</p>
            <p className="truncate text-xs text-fg-muted">{row.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: "roles",
      header: "Roles",
      hideBelow: "md",
      cell: (row) =>
        row.roles.length ? (
          <div className="flex flex-wrap gap-1">
            {row.roles.map((role) => (
              <Badge key={role.id} tone={row.is_super ? "primary" : "neutral"}>
                {role.name}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="text-xs text-fg-subtle">No role</span>
        ),
    },
    {
      key: "campuses",
      header: "Campus",
      hideBelow: "lg",
      cell: (row) =>
        row.campuses.length ? (
          <div className="flex flex-wrap gap-1">
            {row.campuses.map((c) => (
              <Badge key={c.id}>{c.name_en}</Badge>
            ))}
          </div>
        ) : (
          <span className="text-xs text-fg-muted">All campuses</span>
        ),
    },
    {
      key: "status",
      header: "Status",
      cell: (row) => (
        <Badge tone={row.is_active ? "success" : "danger"} dot>
          {row.is_active ? "Active" : "Disabled"}
        </Badge>
      ),
    },
    {
      key: "last_login_at",
      header: "Last sign-in",
      hideBelow: "lg",
      cell: (row) => (
        <span className="text-fg-muted">{row.last_login_at ? dateFormat.format(new Date(row.last_login_at)) : "Never"}</span>
      ),
    },
    ...(canUpdate || canDelete || canViewHistory
      ? [
          {
            key: "actions",
            header: <span className="sr-only">Actions</span>,
            align: "right" as const,
            cell: (row: AdminUser) =>
              // History is read-only, so it is offered even on accounts this user may not edit.
              (manageable(row) || canViewHistory) && (
                <RowActions
                  subject={row.name}
                  actions={[
                    { id: "edit", label: "Edit user", icon: Pencil, hidden: !canUpdate || !manageable(row), onSelect: () => setEditing(row) },
                    {
                      id: "history",
                      label: "View history",
                      icon: History,
                      hidden: !canViewHistory,
                      onSelect: () => router.push(`/admin/audit-log?user_id=${row.id}`),
                    },
                    {
                      id: "delete",
                      label: "Delete user",
                      icon: Trash,
                      danger: true,
                      hidden: !canDelete || !manageable(row) || row.id === me?.id,
                      onSelect: () => setDeleting(row),
                    },
                  ]}
                />
              ),
          },
        ]
      : []),
  ];

  const total = data?.meta.total;
  const pageCount = data?.meta.last_page ?? 1;

  return (
    <PageContainer>
      <PageHeader
        title="Users"
        description="Accounts that can sign in. What each person can open is decided by their roles."
        actions={
          can("users.create") && (
            <Button leftIcon={UserPlus} onClick={() => setEditing("new")}>
              Add user
            </Button>
          )
        }
      />

      <Card flush>
        <div className="border-b border-border p-4">
          <SearchInput
            className="sm:max-w-xs"
            placeholder="Search by name or email…"
            loading={loading && !!search}
            onSearch={(value) => {
              setSearch(value);
              setPage(1);
            }}
          />
        </div>
        <DataTable
          caption="Users"
          rowNumberOffset={data ? (data.meta.current_page - 1) * data.meta.per_page : 0}
          columns={columns}
          rows={data?.data}
          getRowId={(row) => row.id}
          loading={loading}
          error={error}
          onRetry={refetch}
          empty={
            <EmptyState
              compact
              icon={Users}
              title={search ? "No matching users" : "No users yet"}
              description={search ? `Nothing matches “${search}”.` : undefined}
            />
          }
        />
        <div className="border-t border-border px-4 py-3">
          <Pagination page={page} pageCount={pageCount} total={total} pageSize={PAGE_SIZE} onPageChange={setPage} disabled={loading} />
        </div>
      </Card>

      {editing && (
        <UserFormModal
          user={editing === "new" ? null : editing}
          isSelf={editing !== "new" && editing.id === me?.id}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            toast.success(editing === "new" ? "User created" : "User updated", { description: saved.email });
            refetch();
          }}
        />
      )}

      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await adminApi.deleteUser(deleting.id);
          toast.success("User deleted", { description: deleting.email });
          refetch();
        }}
        title="Delete user?"
        description={deleting ? `${deleting.name} will be signed out and can no longer sign in. This cannot be undone.` : undefined}
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        tone="danger"
      />
    </PageContainer>
  );
}

type FieldErrors = Partial<Record<"name" | "email" | "password" | "is_active" | "role_ids", string>>;

function UserFormModal({
  user,
  isSelf,
  onClose,
  onSaved,
}: {
  user: AdminUser | null;
  isSelf: boolean;
  onClose: () => void;
  onSaved: (user: AdminUser) => void;
}) {
  const { user: me } = useAuth();
  const [form, setForm] = useState<UserInput>({
    name: user?.name ?? "",
    email: user?.email ?? "",
    password: "",
    is_active: user?.is_active ?? true,
    role_ids: user?.roles.map((r) => r.id) ?? [],
    campus_ids: user?.campus_ids ?? [],
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const roles = useRequest((signal) => adminApi.listRoles(signal), "roles");
  const lookups = useLookups();

  const { run, pending, error } = useAsyncAction(
    async () => {
      const input = { ...form, name: form.name.trim(), email: form.email.trim() };
      const res = user ? await adminApi.updateUser(user.id, input) : await adminApi.createUser(input);
      return res.data;
    },
    {
      onSuccess: onSaved,
      onError: (err) => {
        if (err instanceof ApiError && err.isValidation) {
          setErrors({
            name: err.fieldError("name"),
            email: err.fieldError("email"),
            password: err.fieldError("password"),
            is_active: err.fieldError("is_active"),
            role_ids: err.fieldError("role_ids") ?? err.fieldError("role_ids.0"),
          });
        }
      },
    },
  );

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: FieldErrors = {};
    if (!form.name.trim()) next.name = "Enter a name.";
    if (!form.email.trim()) next.email = "Enter an email address.";
    if (!user && !form.password) next.password = "Set an initial password.";
    else if (form.password && !/^(?=.*\p{L})(?=.*\p{N}).{8,}$/u.test(form.password)) next.password = "Use at least 8 characters, with letters and numbers.";
    setErrors(next);
    if (Object.keys(next).length === 0) void run();
  };

  const toggleRole = (id: number, checked: boolean) =>
    setForm((f) => ({ ...f, role_ids: checked ? [...f.role_ids, id] : f.role_ids.filter((r) => r !== id) }));

  const toggleCampus = (id: number, checked: boolean) =>
    setForm((f) => ({ ...f, campus_ids: checked ? [...f.campus_ids, id] : f.campus_ids.filter((c) => c !== id) }));

  const formError =
    error && !(error instanceof ApiError && error.isValidation && Object.keys(error.errors).length > 0) ? getErrorMessage(error) : null;

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!pending}
      title={user ? "Edit user" : "Add user"}
      description={user ? user.email : "The person signs in with this email and password."}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="user-form" loading={pending} loadingText="Saving…">
            {user ? "Save changes" : "Create user"}
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {formError && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {formError}
          </p>
        )}
        <Input label="Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} error={errors.name} disabled={pending} />
        <Input
          label="Email"
          type="email"
          required
          autoComplete="off"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          error={errors.email}
          disabled={pending}
        />
        <PasswordInput
          label={user ? "New password" : "Password"}
          hint={user ? "Leave blank to keep the current password." : "At least 8 characters, with letters and numbers."}
          required={!user}
          autoComplete="new-password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          error={errors.password}
          disabled={pending}
        />
        <div>
          <Switch
            label="Active"
            description={isSelf ? "You cannot disable your own account." : "Disabled users cannot sign in and are signed out immediately."}
            checked={form.is_active}
            onChange={(checked) => setForm({ ...form, is_active: checked })}
            disabled={pending || isSelf}
          />
          {errors.is_active && <p className="mt-1 text-xs text-danger">{errors.is_active}</p>}
        </div>

        <fieldset className="flex flex-col gap-2.5">
          <legend className="mb-2 text-sm font-medium">Roles</legend>
          {roles.loading && !roles.data && <p className="text-sm text-fg-muted">Loading roles…</p>}
          {!!roles.error && <p className="text-sm text-danger">{getErrorMessage(roles.error)}</p>}
          {roles.data?.map((role) => (
            <Checkbox
              key={role.id}
              label={role.name}
              description={role.description ?? undefined}
              checked={form.role_ids.includes(role.id)}
              onCheckedChange={(checked) => toggleRole(role.id, checked)}
              // Only a super admin may hand out (or take away) the administrator role.
              disabled={pending || (role.is_super && !me?.is_super)}
            />
          ))}
          {roles.data?.length === 0 && <p className="text-sm text-fg-muted">No roles exist yet.</p>}
          {errors.role_ids && <p className="text-xs text-danger">{errors.role_ids}</p>}
        </fieldset>

        <fieldset className="flex flex-col gap-2.5">
          <legend className="text-sm font-medium">Campus</legend>
          <p className="mb-1 text-xs text-fg-muted">
            Tick the campuses this person works at: they will only see and edit those campuses. Leave all unticked to allow every campus.
          </p>
          {lookups.loading && !lookups.data && <p className="text-sm text-fg-muted">Loading campuses…</p>}
          {lookups.data?.campuses.map((campus) => (
            <Checkbox
              key={campus.id}
              label={campus.name_en}
              checked={form.campus_ids.includes(campus.id)}
              onCheckedChange={(checked) => toggleCampus(campus.id, checked)}
              disabled={pending}
            />
          ))}
          {lookups.data?.campuses.length === 0 && <p className="text-sm text-fg-muted">No campuses exist yet. Add them in Academic Setup.</p>}
        </fieldset>
      </form>
    </Modal>
  );
}
