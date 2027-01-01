"use client";

import { useState } from "react";
import { CalendarDays, DollarSign, Download, Info, TriangleExclamationPoint } from "@/components/icons";
import { Button, Card, EmptyState, ErrorState, Input, LoadingSpinner, SearchInput, useToast } from "@/components/ui";
import { downloadFile } from "@/features/students/api";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { examDownloads, examsApi, type ExamPeriodDetail, type LecturerPayDay, type LecturerPayRow } from "../api";
import { formatDay, matches } from "../shared";
import { SignersEditor } from "../signers-editor";
import { Callout, CardHeading, DayTabs, StatCard } from "../ui";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (n: number | null) => (n === null ? "—" : usd.format(n));

/** "" -> null, "0.5" -> 0.5; undefined when it is not a valid dollar amount (at most 2 decimals). */
function parsePrice(text: string): number | null | undefined {
  const t = text.trim().replace(/^\$/, "");
  if (t === "") return null;
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return undefined;
  return Number(t);
}

/**
 * Step 08: what each lecturer is paid for grading. Papers = paid students marked Present or Delay in Attendance
 * (the roster's sheets); absent (Reject) students are not paid. Total = papers x price per paper, in US dollars.
 * The period has one price; a subject + lecturer may have its own price and a note.
 */
export function LecturerPayStep({ period, onChanged }: { period: ExamPeriodDetail; onChanged: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [dayId, setDayId] = useState<number | null>(period.days[0]?.id ?? null);
  const { data, loading, error, refetch } = useRequest((s) => examsApi.lecturerPay(period.id, dayId, s), [period.id, dayId]);
  const [q, setQ] = useState("");
  const editable = can("exam-periods.update");

  const excel = useAsyncAction(
    () => downloadFile(examDownloads.lecturerPay(period.id), { day_id: dayId ? String(dayId) : undefined }, "lecturer-payment.xlsx"),
    { onError: (err) => toast.error("Export failed", { description: getErrorMessage(err) }) },
  );

  const incomplete = data?.days.reduce((n, d) => n + d.incomplete_rows, 0) ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <Card
        className="exam-accent-top"
        title={<CardHeading icon={DollarSign} tone="green">Lecturer payment</CardHeading>}
        description="Total = present or delayed papers × price."
        actions={
          can("exam-periods.export") && (
            <Button size="sm" variant="outline" leftIcon={Download} onClick={() => void excel.run()} loading={excel.pending} loadingText="Exporting…">
              Excel
            </Button>
          )
        }
      >
        <SearchInput className="mb-3 sm:max-w-xs" placeholder="Search subject or lecturer…" onSearch={setQ} />
        <DayTabs
          days={period.days}
          value={dayId}
          onChange={setDayId}
          extra={{ label: "All days", selected: dayId === null, onSelect: () => setDayId(null) }}
        />
      </Card>

      {!!error && <ErrorState error={error} onRetry={refetch} />}
      {loading && !data && <LoadingSpinner label="Loading lecturer payment…" />}

      {data && (
        <>
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <DefaultPriceCard
              key={String(data.default_price)}
              periodId={period.id}
              price={data.default_price}
              editable={editable}
              onSaved={() => {
                refetch();
                onChanged(); // the stepper shows the price
              }}
            />
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              <StatCard icon={CalendarDays} tone="blue" label={dayId === null ? "Papers, all days" : "Papers this day"} value={data.papers} hint="Present + Delay, paid students" />
              <StatCard icon={DollarSign} tone="green" label={dayId === null ? "Total, all days" : "Total this day"} value={data.amount} format={usd.format} hint={incomplete ? `${incomplete} row(s) not counted yet` : "Every row counted"} delay={60} />
            </div>
          </div>

          {data.default_price === null && (
            <Callout tone="warning" icon={TriangleExclamationPoint} title="Set the price per paper">
              Rows without their own price have no total until the period&apos;s price is set.
            </Callout>
          )}

          {data.days.length === 0 ? (
            <Card className="border-dashed">
              <EmptyState icon={DollarSign} title="Nothing to pay yet" description="Lecturers appear here once their subjects are in the schedule." />
            </Card>
          ) : (
            data.days.map((day) => (
              <DayTable
                key={day.day_id}
                day={day}
                q={q}
                periodId={period.id}
                editable={editable}
                defaultPrice={data.default_price}
                showDate={dayId === null}
                onSaved={refetch}
              />
            ))
          )}
          {q && (
            <p className="flex items-center gap-1.5 text-xs text-fg-muted">
              <Info className="size-3.5" aria-hidden="true" /> The search only narrows this view. Excel still includes every row.
            </p>
          )}

          <SignersEditor
            signers={data.signers}
            labels={["1st: approved by", "2nd: checked by", "3rd: optional", "Right: prepared by"]}
            description="Printed under the list. Empty blocks are hidden."
            editable={editable}
            save={(signers) => examsApi.saveLecturerPaySigners(period.id, signers)}
            onSaved={refetch}
          />
        </>
      )}
    </div>
  );
}

function DefaultPriceCard({ periodId, price, editable, onSaved }: { periodId: number; price: number | null; editable: boolean; onSaved: () => void }) {
  const toast = useToast();
  const [text, setText] = useState(price === null ? "" : price.toFixed(2));
  const parsed = parsePrice(text);
  const save = useAsyncAction((value: number | null) => examsApi.saveLecturerPayPrice(periodId, value), {
    onSuccess: () => {
      toast.success("Price saved");
      onSaved();
    },
    onError: (err) => toast.error("Not saved", { description: getErrorMessage(err) }),
  });

  return (
    <Card title={<CardHeading icon={DollarSign} tone="green">Price per paper</CardHeading>} description="Used for every subject + lecturer that has no price of its own.">
      <div className="flex items-start gap-2">
        <Input
          aria-label="Price per paper in US dollars"
          inputMode="decimal"
          placeholder="0.00"
          leftIcon={DollarSign}
          disabled={!editable || save.pending}
          value={text}
          error={parsed === undefined ? "A dollar amount, up to 2 decimals" : undefined}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && parsed !== undefined && parsed !== price && void save.run(parsed)}
          containerClassName="flex-1"
          className="font-semibold tabular-nums"
        />
        {editable && (
          <Button onClick={() => parsed !== undefined && void save.run(parsed)} loading={save.pending} loadingText="Saving…" disabled={parsed === undefined || parsed === price}>
            Save
          </Button>
        )}
      </div>
    </Card>
  );
}

function DayTable({
  day,
  q,
  periodId,
  editable,
  defaultPrice,
  showDate,
  onSaved,
}: {
  day: LecturerPayDay;
  q: string;
  periodId: number;
  editable: boolean;
  defaultPrice: number | null;
  showDate: boolean;
  onSaved: () => void;
}) {
  const rows = day.rows.filter((r) => matches(q, r.subject, r.lecturer, r.lecturer_code));
  const pending = day.rows.reduce((n, r) => n + r.pending_rooms, 0);

  return (
    <Card
      flush
      title={showDate ? formatDay(day.date) : `${day.rows.length} lecturer row${day.rows.length === 1 ? "" : "s"}`}
      description={day.lunar_text}
      actions={
        <div className="text-right">
          <p className="text-lg font-bold tabular-nums">{money(day.amount)}</p>
          <p className="text-xs text-fg-muted tabular-nums">{day.papers} papers</p>
        </div>
      }
    >
      {(pending > 0 || day.no_lecturer_rooms > 0) && (
        <div className="flex flex-col gap-2 border-b border-border p-3">
          {pending > 0 && (
            <Callout tone="warning" icon={TriangleExclamationPoint}>
              {pending} room(s) have no saved attendance, so their rows have no papers or total yet. Save them on the Attendance step.
            </Callout>
          )}
          {day.no_lecturer_rooms > 0 && (
            <Callout tone="info" icon={Info}>
              {day.no_lecturer_rooms} room(s) have no lecturer, so nobody is paid for them. Set a lecturer on the Schedule step if that is wrong.
            </Callout>
          )}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="dt-stack w-full text-sm sm:min-w-[880px]">
          <thead className="text-left text-xs text-fg-muted">
            <tr className="border-b border-border">
              <th data-plain className="px-4 py-2 font-medium">No</th>
              <th data-plain className="px-4 py-2 font-medium">Subject</th>
              <th data-plain className="px-4 py-2 font-medium">Lecturer</th>
              <th data-plain className="px-4 py-2 text-center font-medium">Papers</th>
              <th data-plain className="px-4 py-2 font-medium">Price / paper</th>
              <th data-plain className="px-4 py-2 text-right font-medium">Total</th>
              <th data-plain className="px-4 py-2 font-medium">Note</th>
              <th data-plain className="w-24 px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <RateRow key={`${r.subject_id}-${r.lecturer_id}-${r.custom_price}-${r.note}`} row={r} periodId={periodId} editable={editable} defaultPrice={defaultPrice} onSaved={onSaved} />
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-fg-muted">
                  {day.rows.length === 0 ? "No lecturer to pay on this day." : `No row matches “${q}”.`}
                </td>
              </tr>
            )}
          </tbody>
          {day.rows.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-border bg-surface-muted font-semibold max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:justify-between max-sm:[&>td:empty]:hidden">
                <td colSpan={3} className="px-4 py-2.5">
                  Total
                </td>
                <td className="px-4 py-2.5 text-center tabular-nums">{day.papers}<span className="font-normal text-fg-muted sm:hidden"> papers</span></td>
                <td />
                <td className="px-4 py-2.5 text-right tabular-nums">{money(day.amount)}</td>
                <td colSpan={2} className="px-4 py-2.5 text-xs font-normal text-fg-muted">
                  {day.incomplete_rows > 0 && `${day.incomplete_rows} row(s) not counted yet`}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Card>
  );
}

/** One subject + lecturer: its own price (blank = the period's price) and a note, saved together. */
function RateRow({ row, periodId, editable, defaultPrice, onSaved }: { row: LecturerPayRow; periodId: number; editable: boolean; defaultPrice: number | null; onSaved: () => void }) {
  const toast = useToast();
  const [price, setPrice] = useState(row.custom_price === null ? "" : row.custom_price.toFixed(2));
  const [note, setNote] = useState(row.note ?? "");
  const parsed = parsePrice(price);
  const dirty = parsed !== row.custom_price || (note.trim() || null) !== row.note;

  const save = useAsyncAction(
    () => examsApi.saveLecturerPayRate(periodId, { subject_id: row.subject_id, lecturer_id: row.lecturer_id, price: parsed ?? null, note: note.trim() || null }),
    {
      onSuccess: () => {
        toast.success("Saved", { description: `${row.subject} · ${row.lecturer}` });
        onSaved();
      },
      onError: (err) => toast.error("Not saved", { description: getErrorMessage(err) }),
    },
  );

  return (
    <tr className={cn("border-b border-border transition-colors last:border-0 hover:bg-surface-hover", row.total === null && "bg-warning-soft/30")}>
      <td className="dt-skip px-4 py-2 tabular-nums text-fg-muted">{row.no}</td>
      <td className="px-4 py-2 font-medium">
        {row.subject}
        {row.rooms > 1 && <span className="block text-xs font-normal text-fg-muted">{row.rooms} rooms</span>}
      </td>
      <td className="px-4 py-2">
        {row.lecturer}
        {row.lecturer_code && <span className="block text-xs text-fg-muted">{row.lecturer_code}</span>}
      </td>
      <td data-label="Papers" className="px-4 py-2 text-center font-semibold tabular-nums">
        {row.papers ?? <span className="text-xs font-normal text-warning-soft-fg">Attendance not saved</span>}
      </td>
      <td data-label="Price / paper" className="px-4 py-2">
        <Input
          aria-label={`Price per paper for ${row.subject}, ${row.lecturer}`}
          inputMode="decimal"
          leftIcon={DollarSign}
          // Blank uses the period's price, shown as the placeholder.
          placeholder={defaultPrice === null ? "Not set" : defaultPrice.toFixed(2)}
          disabled={!editable || save.pending}
          value={price}
          error={parsed === undefined ? "Up to 2 decimals" : undefined}
          onChange={(e) => setPrice(e.target.value)}
          containerClassName="w-32"
          className="tabular-nums"
        />
      </td>
      <td data-label="Total" className="px-4 py-2 text-right font-bold tabular-nums">{money(row.total)}</td>
      <td data-label="Note" className="px-4 py-2">
        <Input aria-label={`Note for ${row.subject}`} placeholder="—" maxLength={255} disabled={!editable || save.pending} value={note} onChange={(e) => setNote(e.target.value)} containerClassName="min-w-36" />
      </td>
      <td className="px-4 py-2 text-right">
        {editable && dirty && (
          <Button size="sm" onClick={() => void save.run()} loading={save.pending} loadingText="Saving…" disabled={parsed === undefined}>
            Save
          </Button>
        )}
      </td>
    </tr>
  );
}
