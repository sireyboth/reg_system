"use client";

import { useState } from "react";
import { ArrowLeftRight, ArrowRight, CalendarDays, Hourglass, Icon, Plus, RotateCcw, UserCheck } from "@/components/icons";
import { Badge, Button, Card, ConfirmationDialog, Drawer, EmptyState, ErrorState, FilterPanel, Input, PageContainer, Pagination, SearchInput, Skeleton, useToast } from "@/components/ui";
import { ExportButton } from "@/features/digital-docs/export-button";
import { ExamHero, SegmentedTabs, StatCard, useExamAccent } from "@/features/exams/ui";
import { ChoiceSelect, DetailItem, formatDate, optionName, StatusBadge, toOptions, useLookups } from "@/features/students/shared";
import { StudentLine } from "@/features/students/student-picker";
import type { Lookups } from "@/features/students/api";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { campusTransfersApi, type CampusTransfer, type TransferFilters, type TransferState } from "./api";
import { NewTransferModal } from "./new-transfer-modal";
import { RegisterModal } from "./register-modal";
import { campusName, daysText, isOneStep, Side, termText } from "./transfer-parts";

const PAGE_SIZE = 20;
const NO_FILTERS: TransferFilters = { state: "", search: "", from_campus_id: "", to_campus_id: "", from: "", to: "" };

/**
 * Student Management > Campus Transfer: a student moves from one campus to another. The old campus moves
 * them out, they wait, and the new campus registers them when they come. They stay one registration; the
 * old campus counts them as Move Out, the new one as Move In (or Unpaid), and the total of all campuses
 * counts them once.
 */
export function CampusTransfersView() {
  useExamAccent();
  const { can } = useAuth();
  const lookups = useLookups();
  const [filters, setFilters] = useState<TransferFilters>(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [opened, setOpened] = useState<CampusTransfer | null>(null);
  const [creating, setCreating] = useState(false);
  const [registering, setRegistering] = useState<CampusTransfer | null>(null);

  const { data, loading, error, refetch } = useRequest((signal) => campusTransfersApi.list(filters, page, PAGE_SIZE, signal), { filters, page });
  const rows = data?.data;
  const filtered = Object.entries(filters).some(([key, value]) => key !== "state" && value);
  const campuses = toOptions(data?.campuses);
  const waiting = data?.counts.waiting ?? 0;

  const set = (key: keyof TransferFilters) => (value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  };

  return (
    <PageContainer>
      <ExamHero
        eyebrow={<Badge tone="neutral">Student Management</Badge>}
        title="Campus Transfer"
        chips={<span className="text-sm text-fg-muted">ប្តូរសាខា · Move out at the old campus, then register at the new one. The student keeps one record and the full history.</span>}
        actions={
          <>
            {can("campus-transfers.export") && <ExportButton disabled={!data?.meta.total} onExport={() => campusTransfersApi.export(filters)} />}
            {can("campus-transfers.create") && (
              <Button leftIcon={Plus} onClick={() => setCreating(true)}>
                New transfer
              </Button>
            )}
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="max-sm:col-span-2">
          <StatCard icon={Hourglass} tone="orange" label="Waiting to register" value={waiting} />
        </div>
        <StatCard icon={ArrowLeftRight} tone="blue" label="All transfers" value={data?.counts.total ?? 0} delay={40} />
        <StatCard icon={CalendarDays} tone="green" label="Moved this month" value={data?.counts.this_month ?? 0} delay={80} />
      </div>

      <Card flush>
        <div className="border-b border-border p-4">
          <SegmentedTabs<TransferState>
            items={[
              { id: "", label: "All" },
              { id: "waiting", label: waiting ? `Waiting (${waiting})` : "Waiting" },
              { id: "completed", label: "Completed" },
            ]}
            value={filters.state}
            onChange={(state) => {
              setFilters((f) => ({ ...f, state }));
              setPage(1);
            }}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 border-b border-border p-4 lg:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))] lg:items-end">
          <SearchInput className="col-span-2 lg:col-span-1" placeholder="Search ID or name…" loading={loading && !!filters.search} onSearch={set("search")} />
          <FilterPanel active={[filters.from_campus_id, filters.to_campus_id, filters.from, filters.to].filter(Boolean).length}>
          <ChoiceSelect id="ct-from-campus" label="From campus" emptyLabel="Any campus" options={campuses} value={filters.from_campus_id} onChange={set("from_campus_id")} />
          <ChoiceSelect id="ct-to-campus" label="To campus" emptyLabel="Any campus" options={campuses} value={filters.to_campus_id} onChange={set("to_campus_id")} />
          <Input id="ct-from" label="Moved out from" type="date" max={filters.to || undefined} value={filters.from} onChange={(e) => set("from")(e.target.value)} />
          <Input id="ct-to" label="Moved out until" type="date" min={filters.from || undefined} value={filters.to} onChange={(e) => set("to")(e.target.value)} />
          </FilterPanel>
        </div>

        {loading && !rows && (
          <div className="flex flex-col gap-3 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        )}
        {!!error && !rows && <ErrorState compact error={error} onRetry={refetch} className="p-6" />}
        {rows?.length === 0 && (
          <EmptyState
            compact
            icon={ArrowLeftRight}
            title={filtered ? "No matching transfers" : filters.state === "waiting" ? "Nobody is waiting" : "No transfers yet"}
            description={
              filtered
                ? "Change the search or the filters."
                : filters.state === "waiting"
                  ? "Students who moved out and are not registered at the new campus yet are listed here."
                  : "Students moved with New transfer are listed here. Moves made before this page existed are not."
            }
            className="py-10"
          />
        )}

        {rows && rows.length > 0 && (
          <ul className={cn("divide-y divide-border transition-opacity", loading && "opacity-60")}>
            {rows.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => setOpened(row)}
                  className="grid w-full gap-x-6 gap-y-2.5 p-4 text-left transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] md:items-center"
                >
                  <StudentLine student={row.student} />
                  <span className="max-md:pl-11">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Route from={row.from_campus} to={row.to_campus} />
                      {row.state === "waiting" ? <WaitingBadge days={row.days_waiting} /> : <StatusBadge code={row.to_status} label={optionName(lookups.data, "term_status", row.to_status)} />}
                    </span>
                    <span className="mt-0.5 line-clamp-1 text-xs text-fg-muted">{row.reason}</span>
                  </span>
                  <span className="flex items-center gap-3 max-md:pl-11 md:flex-col md:items-end md:gap-1">
                    <span className="text-sm font-medium tabular-nums">{formatDate(row.moved_on)}</span>
                    <span className="text-xs text-fg-muted">{termText(row.year_level, row.semester)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="border-t border-border px-4 py-3">
          <Pagination page={page} pageCount={data?.meta.last_page ?? 1} total={data?.meta.total} pageSize={PAGE_SIZE} onPageChange={setPage} disabled={loading} />
        </div>
      </Card>

      {opened && (
        <TransferDrawer
          transfer={opened}
          lookups={lookups.data}
          canUndo={can("campus-transfers.delete") && opened.can_undo}
          onRegister={can("campus-transfers.create") && opened.can_register ? () => setRegistering(opened) : undefined}
          onClose={() => setOpened(null)}
          onUndone={(transfer) => {
            setOpened(transfer);
            refetch();
          }}
        />
      )}
      {registering && (
        <RegisterModal
          transfer={registering}
          campuses={data?.campuses ?? []}
          lookups={lookups.data}
          onClose={() => setRegistering(null)}
          onRegistered={(transfer) => {
            setRegistering(null);
            setOpened(transfer);
            refetch();
          }}
        />
      )}
      {creating && (
        <NewTransferModal
          lookups={lookups.data}
          campuses={data?.campuses ?? []}
          onClose={() => setCreating(false)}
          onCreated={(transfer) => {
            setCreating(false);
            setOpened(transfer);
            refetch();
          }}
        />
      )}
    </PageContainer>
  );
}

/** "SMC → TK". */
function Route({ from, to }: { from: CampusTransfer["from_campus"]; to: CampusTransfer["to_campus"] }) {
  return (
    <span className="flex items-center gap-2 text-sm font-semibold">
      <span className="text-fg-muted">{campusName(from)}</span>
      <Icon icon={ArrowRight} size={15} className="text-fg-subtle" />
      <span className="sr-only">to</span>
      <span>{campusName(to)}</span>
    </span>
  );
}

const WaitingBadge = ({ days }: { days: number | null }) => (
  <Badge tone="warning">
    <Icon icon={Hourglass} size={12} />
    Waiting {daysText(days)}
  </Badge>
);

function TransferDrawer({
  transfer: t,
  lookups,
  canUndo,
  onRegister,
  onClose,
  onUndone,
}: {
  transfer: CampusTransfer;
  lookups: Lookups | undefined;
  canUndo: boolean;
  onRegister?: () => void;
  onClose: () => void;
  /** The transfer as it is now, or null when it is gone. */
  onUndone: (transfer: CampusTransfer | null) => void;
}) {
  const toast = useToast();
  const [undoing, setUndoing] = useState(false);
  const name = t.student.name_en;
  const from = t.from_campus?.name_en ?? "—";
  const to = t.to_campus?.name_en ?? "—";
  const waiting = t.state === "waiting";
  const otherCampus = !waiting && t.planned_campus && t.planned_campus.id !== t.to_campus?.id;
  const statusName = (code: string) => optionName(lookups, "term_status", code);

  // What "taking back" means depends on how far the move is.
  const undo = waiting
    ? {
        button: "Cancel move out",
        title: "Cancel this move out?",
        text: `${name} stays at ${from} with the status and class lists from before. Use this when the student decides not to move. Months already saved do not change.`,
        run: async () => {
          await campusTransfersApi.undo(t.id);
          toast.success("Move out cancelled", { description: `${name} stays at ${from}.` });
          onUndone(null);
        },
      }
    : isOneStep(t)
      ? {
          button: "Undo transfer",
          title: "Undo this transfer?",
          text: `${name} goes back to ${from} with the shift, status and class lists from before the move, and is taken off the new class lists. Months already saved do not change. Use this only for a mistake; if the student really returns, make a new transfer.`,
          run: async () => {
            await campusTransfersApi.undo(t.id);
            toast.success("Transfer undone", { description: `${name} is back at ${from}.` });
            onUndone(null);
          },
        }
      : {
          button: "Undo registration",
          title: "Undo this registration?",
          text: `${name} is waiting again, as Campus Move Out of ${from}, and is taken off the new class lists. Months already saved do not change. Use this only for a mistake; if the student really returns, make a new transfer.`,
          run: async () => {
            const back = await campusTransfersApi.undoRegistration(t.id);
            toast.success("Registration undone", { description: `${name} is waiting to register again.` });
            setUndoing(false);
            onUndone(back);
          },
        };

  return (
    <Drawer
      open
      onClose={onClose}
      title={<Route from={t.from_campus} to={t.to_campus} />}
      description={waiting ? "Moved out, not registered at the new campus yet" : "Moved and registered at the new campus"}
      footer={
        (canUndo || onRegister) && (
          <>
            {canUndo && (
              <Button variant="outline" leftIcon={RotateCcw} className="text-danger" onClick={() => setUndoing(true)}>
                {undo.button}
              </Button>
            )}
            {onRegister && (
              <Button leftIcon={UserCheck} onClick={onRegister}>
                Register
              </Button>
            )}
          </>
        )
      }
    >
      <div className="flex flex-col gap-5">
        <StudentLine student={t.student} />

        <div className="grid gap-3 sm:grid-cols-2">
          <Side label="Old campus" campus={from} detail={t.from_shift ?? "No shift"}>
            <StatusBadge code="campus_move_out" label={statusName("campus_move_out") || "Campus move out"} />
          </Side>
          <Side label={waiting ? "Going to" : "New campus"} campus={to} detail={waiting ? "Not registered yet" : (t.to_shift ?? "No shift")}>
            {waiting ? <WaitingBadge days={t.days_waiting} /> : <StatusBadge code={t.to_status} label={statusName(t.to_status)} />}
          </Side>
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <DetailItem label="Moved out">{formatDate(t.moved_on)}</DetailItem>
          <DetailItem label="Registered">{waiting ? "Not yet" : formatDate(t.registered_on)}</DetailItem>
          <DetailItem label="Semester they left">{termText(t.year_level, t.semester)}</DetailItem>
          <DetailItem label="Status before">{statusName(t.from_status)}</DetailItem>
          {!waiting && (t.registered_year_level !== t.year_level || t.registered_semester !== t.semester) && (
            <DetailItem label="Continues in" className="col-span-2">
              {termText(t.registered_year_level, t.registered_semester)}
            </DetailItem>
          )}
          {otherCampus && (
            <DetailItem label="Campus first said" className="col-span-2">
              {`${t.planned_campus?.name_en}, but registered at ${to}`}
            </DetailItem>
          )}
          <DetailItem label="Reason" className="col-span-2">
            <span className="whitespace-pre-line">{t.reason}</span>
          </DetailItem>
          <DetailItem label="Move recorded" className="col-span-2">
            {[formatDate(t.created_at, true), t.created_by].filter(Boolean).join(" · ")}
          </DetailItem>
          {!waiting && !isOneStep(t) && t.registered_by && (
            <DetailItem label="Registered by" className="col-span-2">
              {t.registered_by}
            </DetailItem>
          )}
        </dl>
      </div>

      <ConfirmationDialog open={undoing} onClose={() => setUndoing(false)} tone="danger" title={undo.title} description={undo.text} confirmLabel={undo.button} cancelLabel={waiting ? "Keep waiting" : undefined} pendingLabel="Working…" onConfirm={undo.run} />
    </Drawer>
  );
}
