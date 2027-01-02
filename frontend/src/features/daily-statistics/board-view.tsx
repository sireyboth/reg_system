"use client";

import { useState } from "react";
import { Pencil, Printer } from "@/components/icons";
import { Button, ButtonLink, Card, EmptyState, ErrorState, PageContainer, PageHeader, Skeleton } from "@/components/ui";
import { ChoiceSelect } from "@/features/students/shared";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { dailyApi } from "./api";
import { BoardSettingsModal } from "./board-settings";
import { BoardSheet } from "./board-sheet";

/** Year 1 payment: today, the plan and how far it is reached, each intake and earlier batches. */
export function BoardView() {
  const { can } = useAuth();
  const [batchId, setBatchId] = useState("");
  const [editing, setEditing] = useState(false);
  const { data, loading, error, refetch } = useRequest((signal) => dailyApi.board(batchId || undefined, signal), { batchId });

  return (
    <PageContainer width="full">
      <PageHeader
        title="Year 1 Payment"
        titleInTabs
        description="Students who paid to enter Year 1: today, against the plan, and next to earlier batches."
        actions={
          data?.campuses.length ? (
            <>
              {can("monthly-report.update") && (
                <Button variant="outline" leftIcon={Pencil} onClick={() => setEditing(true)}>
                  Plan &amp; dates
                </Button>
              )}
              <ButtonLink href={`/monthly-report/year-one/print${batchId ? `?batch_id=${batchId}` : ""}`} leftIcon={Printer}>
                Print / PDF
              </ButtonLink>
            </>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-5">
        <Card>
          <div className="sm:max-w-xs">
            <ChoiceSelect
              id="yb-batch"
              label="Batch"
              required
              value={batchId || String(data?.batch_id ?? "")}
              onChange={setBatchId}
              options={(data?.batches ?? []).map((b) => ({ value: String(b.id), label: b.label }))}
            />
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
          <div className={cn("overflow-x-auto rounded-xl border border-border bg-white shadow-xs transition-opacity", loading && "opacity-60")}>
            <div className="mx-auto w-fit">
              <BoardSheet board={data} />
            </div>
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
