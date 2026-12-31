"use client";

import { Checkbox, Select, Skeleton } from "@/components/ui";
import type { Lookup, Lookups } from "@/features/students/api";
import { ChoiceSelect, optionName, toOptions } from "@/features/students/shared";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import type { CampusTransfer, TransferClass, TransferStatus } from "./api";

/** Pieces shared by the New transfer and Register windows. */

export const campusName = (c: Lookup | null) => c?.code || c?.name_en || "—";

export const daysText = (days: number | null) => (!days ? "since today" : days === 1 ? "1 day" : `${days} days`);

export const termText = (year: number | null, semester: number | null) => `Year ${year ?? "—"} · Semester ${semester ?? "—"}`;

export const isOneStep = (t: CampusTransfer) => t.planned_campus === null;

const classMeta = (c: TransferClass) => [c.shift, c.time, c.lecturer].filter(Boolean).join(" · ");

/** The messages of a refused form by field; anything that is not about a field goes under "form". */
export function readErrors<F extends string>(err: unknown, fields: readonly F[]): Partial<Record<F | "form", string>> {
  if (!(err instanceof ApiError && err.isValidation)) return { form: getErrorMessage(err) } as Partial<Record<F | "form", string>>;
  const found = fields.map((f) => [f, err.fieldError(f)] as const).filter(([, message]) => message);
  return (found.length ? Object.fromEntries(found) : { form: getErrorMessage(err) }) as Partial<Record<F | "form", string>>;
}

export function Side({ label, campus, detail, muted, children }: { label: string; campus: string; detail?: string | null; muted?: boolean; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface-muted/50 p-3.5">
      <p className="text-xs text-fg-muted">{label}</p>
      <p className={muted ? "mt-0.5 text-fg-muted" : "mt-0.5 font-semibold"}>{campus}</p>
      {detail && <p className="text-sm text-fg-muted">{detail}</p>}
      {children && <div className="mt-2.5 flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export type Place = { shiftId: string; groupId: string; status: TransferStatus };

/** Shift, status and group at the new campus. */
export function PlaceFields({
  lookups,
  campusId,
  term,
  value,
  onChange,
  errors,
  pending,
}: {
  lookups: Lookups;
  campusId: string;
  term: string;
  value: Place;
  onChange: (place: Place) => void;
  errors: Partial<Record<"to_shift_id" | "to_status" | "to_class_group_id", string>>;
  pending: boolean;
}) {
  const groups = toOptions(lookups.class_groups.filter((g) => !g.campus_id || String(g.campus_id) === campusId));
  const set = (part: Partial<Place>) => onChange({ ...value, ...part });

  return (
    <>
      <Select id="ct-shift" label="New shift" required options={toOptions(lookups.shifts, true)} value={value.shiftId} onValueChange={(shiftId) => set({ shiftId })} error={errors.to_shift_id} disabled={pending} />
      <Select
        id="ct-status"
        label={`Status at the new campus (${term})`}
        required
        options={(["campus_move_in", "unpaid"] as const).map((code) => ({ value: code, label: optionName(lookups, "term_status", code) }))}
        value={value.status}
        onValueChange={(v) => set({ status: v as TransferStatus })}
        hint={value.status === "unpaid" ? "Counted as Unpaid, not as Move In, until you change it after they pay." : undefined}
        error={errors.to_status}
        disabled={pending}
      />
      {groups.length > 0 && <ChoiceSelect id="ct-group" label="New group" options={groups} value={value.groupId} onChange={(groupId) => set({ groupId })} error={errors.to_class_group_id} disabled={pending || !campusId} />}
    </>
  );
}

export function LeavingClasses({ classes }: { classes: TransferClass[] }) {
  return (
    <div>
      <p className="mb-2 text-xs font-medium text-fg-muted">Leaves these class lists on the move date</p>
      {classes.length === 0 ? (
        <p className="text-sm text-fg-muted">Not on any class list now.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {classes.map((c) => (
            <li key={c.id} className="text-sm">
              <span className="font-medium">{c.subject}</span>
              <span className="block text-xs text-fg-muted">{classMeta(c)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Only the boxes staff changed; the others follow the new shift. */
export type ClassChoices = Record<number, boolean>;

export const joins = (c: TransferClass, choices: ClassChoices, shiftId: string) => choices[c.id] ?? String(c.shift_id) === shiftId;

export function JoiningClasses({
  classes,
  choices,
  onChange,
  shiftId,
  chosen,
  loading,
  error,
  pending,
}: {
  classes: TransferClass[];
  choices: ClassChoices;
  onChange: (choices: ClassChoices) => void;
  shiftId: string;
  /** A campus is chosen. */
  chosen: boolean;
  loading: boolean;
  error?: string;
  pending: boolean;
}) {
  return (
    <div>
      <p className="mb-2 text-xs font-medium text-fg-muted">Joins these class lists at the new campus</p>
      {!chosen ? (
        <p className="text-sm text-fg-muted">Choose the new campus first.</p>
      ) : loading ? (
        <Skeleton className="h-10" />
      ) : classes.length === 0 ? (
        <p className="text-sm text-fg-muted">No running class there for this batch, major and semester. Add the student from the class page later.</p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {classes.map((c) => (
            <Checkbox key={c.id} checked={joins(c, choices, shiftId)} onCheckedChange={(on) => onChange({ ...choices, [c.id]: on })} label={c.subject} description={classMeta(c)} disabled={pending} />
          ))}
          {!classes.some((c) => joins(c, choices, shiftId)) && <p className="text-xs text-warning-soft-fg">Nothing is ticked: the student will not be on any class list at the new campus.</p>}
        </div>
      )}
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    </div>
  );
}
