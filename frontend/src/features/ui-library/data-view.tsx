"use client";

import { useState } from "react";
import { Inbox, Plus } from "@/components/icons";
import {
  Avatar,
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  LoadingSpinner,
  PageContainer,
  PageHeader,
  Pagination,
  ProgressBar,
  SearchInput,
  Skeleton,
  SkeletonText,
  Switch,
  useToast,
  type DataTableColumn,
  type SortState,
} from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { DemoRow, DemoSection } from "./demo-section";
import { fetchDemoRecords, type DemoRecord } from "./demo-data";

const PAGE_SIZE = 10;

const statusTone = { active: "success", pending: "warning", suspended: "danger" } as const;

const columns: DataTableColumn<DemoRecord>[] = [
  {
    key: "name",
    header: "Name",
    sortable: true,
    className: "min-w-56",
    cell: (row) => (
      <div className="flex items-center gap-3">
        <Avatar name={row.name} size="sm" />
        <div className="min-w-0">
          <p className="truncate font-medium">{row.name}</p>
          <p className="truncate text-xs text-fg-muted">{row.email}</p>
        </div>
      </div>
    ),
  },
  { key: "role", header: "Role", sortable: true, hideBelow: "md" },
  {
    key: "status",
    header: "Status",
    sortable: true,
    cell: (row) => (
      <Badge tone={statusTone[row.status]} dot>
        {row.status.charAt(0).toUpperCase() + row.status.slice(1)}
      </Badge>
    ),
  },
  { key: "createdAt", header: "Created", sortable: true, align: "right", hideBelow: "sm" },
];

export function DataView() {
  const toast = useToast();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortState>(null);
  const [page, setPage] = useState(1);
  const [fail, setFail] = useState(false);

  // Any change to the key aborts the in-flight request and starts a new one.
  const query = { search, sort, page, pageSize: PAGE_SIZE, fail };
  const { data, loading, error, refetch } = useRequest((signal) => fetchDemoRecords(query, signal), query);
  const pageCount = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <PageContainer>
      <PageHeader
        title="Data & Feedback"
        description="Tables, pagination and every loading, empty, error and notification state."
      />

      <div className="grid gap-6">
        <Card flush>
          <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center">
            <SearchInput
              className="sm:max-w-xs"
              placeholder="Search by name or email…"
              loading={loading && !!search}
              onSearch={(value) => {
                setSearch(value);
                setPage(1);
              }}
            />
            <div className="sm:ml-auto">
              <Switch size="sm" label="Simulate failure" checked={fail} onChange={setFail} />
            </div>
          </div>
          <DataTable
            caption="Demo records"
            rowNumberOffset={(page - 1) * PAGE_SIZE}
            columns={columns}
            rows={data?.data}
            getRowId={(row) => row.id}
            loading={loading}
            error={error}
            onRetry={refetch}
            sort={sort}
            onSortChange={(next) => {
              setSort(next);
              setPage(1);
            }}
            onRowClick={(row) => toast.info(row.name, { description: row.email })}
            empty={
              <EmptyState
                compact
                title="No matching records"
                description={search ? `Nothing matches “${search}”.` : "There are no records yet."}
              />
            }
          />
          <div className="border-t border-border px-4 py-3">
            <Pagination page={page} pageCount={pageCount} total={data?.total} pageSize={PAGE_SIZE} onPageChange={setPage} disabled={loading} />
          </div>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <DemoSection title="Notifications" description="Toasts stack, pause on hover and announce to screen readers.">
            <DemoRow>
              <Button variant="outline" onClick={() => toast.success("Saved successfully")}>
                Success
              </Button>
              <Button variant="outline" onClick={() => toast.info("New version available", { description: "Refresh to update." })}>
                Info
              </Button>
              <Button variant="outline" onClick={() => toast.warning("Storage almost full")}>
                Warning
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  toast.error("Could not save changes", {
                    description: "The server did not respond.",
                    action: { label: "Retry", onClick: () => toast.success("Retried") },
                  })
                }
              >
                Error
              </Button>
            </DemoRow>
          </DemoSection>

          <DemoSection title="Loading indicators">
            <div className="flex flex-col gap-4">
              <DemoRow>
                <LoadingSpinner size={16} />
                <LoadingSpinner size={20} className="text-primary" />
                <LoadingSpinner size={28} className="text-fg-subtle" />
              </DemoRow>
              <ProgressBar />
              <div className="flex items-center gap-3">
                <Skeleton className="size-10 rounded-full" />
                <SkeletonText lines={2} className="flex-1" />
              </div>
            </div>
          </DemoSection>

          <Card>
            <EmptyState
              icon={Inbox}
              title="No registrations yet"
              description="When people register, they will appear here."
              action={
                <Button size="sm" leftIcon={Plus} iconMotion="rotate">
                  Add registration
                </Button>
              }
            />
          </Card>

          <Card>
            <ErrorState error={new Error("We could not load this section.")} onRetry={() => new Promise((r) => setTimeout(r, 1000))} />
          </Card>
        </div>
      </div>
    </PageContainer>
  );
}
