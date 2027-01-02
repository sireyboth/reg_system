"use client";

import { useState } from "react";
import { Pencil, Printer, RefreshCw } from "@/components/icons";
import { Button, ButtonLink, Card, EmptyState, ErrorState, Input, PageContainer, PageHeader, Skeleton } from "@/components/ui";
import { ChoiceSelect } from "@/features/students/shared";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { dailyApi, type BoardFilters } from "./api";
import { BoardSettingsModal } from "./board-settings";
import { BoardSheet } from "./board-sheet";

/** Year 1 payment: today, the plan and how far it is reached, each intake and earlier batches. */
export function BoardView() {
  const { can } = useAuth();
  const [filters, setFilters] = useState<BoardFilters>({});
  const [editing, setEditing] = useState(false);
  const { data, loading, error, refetch } = useRequest((signal) => dailyApi.board(filters, signal), filters);
  const query = new URLSearchParams(Object.entries(filters).filter((e): e is [string, string] => Boolean(e[1]))).toString();
  // Today is left out of the filters, so a page left open moves on with the day.
  const pickDate = (date: string) => setFilters((f) => ({ ...f, date: date && date !== data?.today ? date : undefined }));

  return (
    <PageContainer width="full">
      <PageHeader
        title="Year 1 Payment"
        titleInTabs
        description="Students who paid to enter Year 1, kept day by day."
        actions={
          data?.campuses.length ? (
            <>
              {/* Students added since the page was opened are counted only when asked for again. */}
              <Button variant="outline" leftIcon={RefreshCw} loading={loading} loadingText="Updating…" onClick={() => refetch()}>
                Update data
              </Button>
              {can("monthly-report.update") && (
                <Button variant="outline" leftIcon={Pencil} onClick={() => setEditing(true)}>
                  Edit board
                </Button>
              )}
              <ButtonLink href={`/monthly-report/year-one/print${query ? `?${query}` : ""}`} leftIcon={Printer}>
                Print / PDF
              </ButtonLink>
            </>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-5">
        <Card>
          <div className="grid gap-4 sm:max-w-xl sm:grid-cols-2">
            <ChoiceSelect
              id="yb-batch"
              label="Batch"
              required
              value={filters.batch_id ?? String(data?.batch_id ?? "")}
              onChange={(v) => setFilters((f) => ({ ...f, batch_id: v || undefined }))}
              options={(data?.batches ?? []).map((b) => ({ value: String(b.id), label: b.label }))}
            />
            <Input id="yb-date" type="date" label="Day" value={filters.date ?? data?.today ?? ""} max={data?.today} onChange={(e) => pickDate(e.target.value)} />
          </div>
        </Card>
        {error && !data ? (
          <Card>
            <ErrorState error={error} onRetry={refetch} />
          </Card>
        ) : !data ? (
          <Skeleton className="h-[600px] rounded-xl" />
        ) : !data.campuses.length ? (
          <Card>
            <EmptyState title="No students yet" description="Nobody of this batch has paid for Year 1." />
          </Card>
        ) : (
          <div className={cn("overflow-hidden rounded-xl border border-border bg-white shadow-xs transition-opacity", loading && "opacity-60")}>
            <BoardSheet board={data} onPick={pickDate} />
          </div>
        )}
      </div>
      {editing && data && (
        <BoardSettingsModal
          board={data}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            refetch();
          }}
        />
      )}
    </PageContainer>
  );
}
