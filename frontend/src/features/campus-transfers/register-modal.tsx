"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight, Icon, Info, TriangleAlert } from "@/components/icons";
import { Button, ErrorState, Input, Modal, Select, Skeleton, useToast } from "@/components/ui";
import { todayIso } from "@/features/calendar/events";
import { Callout } from "@/features/exams/ui";
import type { Lookups } from "@/features/students/api";
import { formatDate, optionName, StatusBadge, toOptions } from "@/features/students/shared";
import { StudentLine } from "@/features/students/student-picker";
import { useRequest } from "@/hooks/use-request";
import { campusTransfersApi, type CampusTransfer, type Registration, type TransferCampus } from "./api";
import { daysText, joins, JoiningClasses, PlaceFields, readErrors, Side, termText, type ClassChoices, type Place } from "./transfer-parts";

const FIELDS = ["to_campus_id", "to_shift_id", "to_class_group_id", "to_status", "registered_on", "semester", "class_ids"] as const;
type Errors = Partial<Record<(typeof FIELDS)[number] | "form", string>>;

/** Step 2 of a campus transfer: the waiting student came to the new campus. */
export function RegisterModal({ transfer: t, campuses, lookups, onClose, onRegistered }: { transfer: CampusTransfer; campuses: TransferCampus[]; lookups: Lookups | undefined; onClose: () => void; onRegistered: (transfer: CampusTransfer) => void }) {
  const toast = useToast();
  // Any own campus except the one they left: a student may come to another campus than they first said.
  const choices = campuses.filter((c) => c.own && c.id !== t.from_campus?.id);
  const [campusId, setCampusId] = useState(choices.some((c) => c.id === t.to_campus?.id) ? String(t.to_campus?.id) : "");
  const [term, setTerm] = useState({ year_level: t.year_level, semester: t.semester });
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Errors>({});

  // Asked again when the campus or the semester changes: the classes to join depend on both.
  const details = useRequest((signal) => campusTransfersApi.registration(t.id, campusId, term, signal), { id: t.id, campusId, term });
  const ready = !!details.data && !details.data.problem && !!lookups;

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      dismissible={!pending}
      title="Register at the new campus"
      description="ចុះឈ្មោះនៅសាខាថ្មី · The student came to the new campus and continues studying there."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="register-form" loading={pending} loadingText="Registering…" disabled={!ready || details.loading}>
            Register student
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <StudentLine student={t.student} />
        {!details.data && (details.error ? <ErrorState compact error={details.error} onRetry={details.refetch} /> : <Skeleton className="h-40" />)}
        {details.data?.problem && <Callout tone="warning" icon={TriangleAlert} title="This student cannot be registered">{details.data.problem}</Callout>}
        {ready && (
          <RegisterFields
            transfer={t}
            registration={details.data!}
            campuses={choices}
            lookups={lookups}
            campusId={campusId}
            onCampus={setCampusId}
            term={term}
            onTerm={setTerm}
            loadingClasses={details.loading}
            pending={pending}
            errors={errors}
            onSubmit={async (input) => {
              setPending(true);
              setErrors({});
              try {
                const done = await campusTransfersApi.register(t.id, input);
                toast.success("Student registered", { description: `${done.student.name_en} now studies at ${done.to_campus?.name_en}.` });
                onRegistered(done);
              } catch (err) {
                setErrors(readErrors(err, FIELDS));
                setPending(false);
              }
            }}
          />
        )}
        {errors.form && <Callout tone="danger" icon={TriangleAlert} title={errors.form} />}
      </div>
    </Modal>
  );
}

function RegisterFields({
  transfer: t,
  registration,
  campuses,
  lookups,
  campusId,
  onCampus,
  term,
  onTerm,
  loadingClasses,
  pending,
  errors: serverErrors,
  onSubmit,
}: {
  transfer: CampusTransfer;
  registration: Registration;
  campuses: TransferCampus[];
  lookups: Lookups;
  campusId: string;
  onCampus: (id: string) => void;
  term: { year_level: number; semester: number };
  onTerm: (term: { year_level: number; semester: number }) => void;
  loadingClasses: boolean;
  pending: boolean;
  errors: Errors;
  onSubmit: (input: Parameters<typeof campusTransfersApi.register>[1]) => Promise<void>;
}) {
  // A student who owed the fee when they left still owes it: Unpaid until the office changes it.
  const [place, setPlace] = useState<Place>({ shiftId: registration.from_shift_id ? String(registration.from_shift_id) : "", groupId: "", status: t.from_status === "unpaid" ? "unpaid" : "campus_move_in" });
  const [registeredOn, setRegisteredOn] = useState(todayIso());
  const [choices, setChoices] = useState<ClassChoices>({});
  const [errors, setErrors] = useState<Errors>({});
  const shown = { ...serverErrors, ...Object.fromEntries(Object.entries(errors).filter(([, v]) => v)) } as Errors;

  const campus = campuses.find((c) => String(c.id) === campusId);
  const joining = campusId && !loadingClasses ? registration.joining : [];
  const termKey = (x: { year_level: number; semester: number }) => `${x.year_level}-${x.semester}`;
  const sameTerm = term.year_level === t.year_level && term.semester === t.semester;
  const statusName = (code: string) => optionName(lookups, "term_status", code);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pending || loadingClasses) return;
    const next: Errors = {
      to_campus_id: campusId ? undefined : "Choose the campus where the student registers.",
      to_shift_id: place.shiftId ? undefined : "Choose the shift at the new campus.",
      registered_on: !registeredOn
        ? "Choose the date."
        : registeredOn > todayIso()
          ? "The registration date cannot be in the future."
          : registeredOn < t.moved_on
            ? "The student cannot register before the day they moved out."
            : undefined,
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    void onSubmit({
      to_campus_id: Number(campusId),
      to_shift_id: Number(place.shiftId),
      to_class_group_id: place.groupId ? Number(place.groupId) : null,
      to_status: place.status,
      registered_on: registeredOn,
      ...term,
      class_ids: joining.filter((c) => joins(c, choices, place.shiftId)).map((c) => c.id),
    });
  };

  return (
    <form id="register-form" onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div className="grid items-stretch gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <Side label="Moved out from" campus={t.from_campus?.name_en ?? "—"} detail={`${formatDate(t.moved_on)} · waiting ${daysText(t.days_waiting)}`}>
          <StatusBadge code="campus_move_out" label={statusName("campus_move_out")} />
        </Side>
        <span className="hidden place-items-center text-fg-subtle sm:grid">
          <Icon icon={ArrowRight} size={20} />
        </span>
        <Side label="Registers at" campus={campus?.name_en ?? "Choose the campus"} detail={campus && lookups.shifts.find((s) => String(s.id) === place.shiftId)?.name_en} muted={!campus}>
          {campus && <StatusBadge code={place.status} label={statusName(place.status)} />}
        </Side>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          id="ct-campus"
          label="Campus"
          required
          options={toOptions(campuses)}
          value={campusId}
          onValueChange={(v) => {
            onCampus(v);
            setPlace({ ...place, groupId: "" });
            setChoices({});
          }}
          hint={campus && campus.id !== t.planned_campus?.id ? `The student first said ${t.planned_campus?.name_en}. The history keeps both.` : undefined}
          error={shown.to_campus_id}
          disabled={pending}
        />
        <Input id="ct-date" label="Registration date" type="date" required min={t.moved_on} max={todayIso()} value={registeredOn} onChange={(e) => setRegisteredOn(e.target.value)} error={shown.registered_on} disabled={pending} />
        <Select
          id="ct-term"
          label="Continues in"
          required
          options={registration.semesters.map((x) => ({ value: termKey(x), label: termText(x.year_level, x.semester) }))}
          value={termKey(term)}
          onValueChange={(v) => {
            const [year_level, semester] = v.split("-").map(Number);
            onTerm({ year_level, semester });
            setChoices({});
          }}
          hint={sameTerm ? "The semester they left." : `${termText(t.year_level, t.semester)} stays Campus Move Out at ${t.from_campus?.name_en}. The new semester is added at the new campus.`}
          error={shown.semester}
          disabled={pending}
        />
        <PlaceFields lookups={lookups} campusId={campusId} term={termText(term.year_level, term.semester)} value={place} onChange={setPlace} errors={shown} pending={pending} />
      </div>

      <section className="rounded-xl border border-border">
        <h3 className="border-b border-border px-4 py-3 text-sm font-semibold">Attendance</h3>
        <div className="p-4">
          <JoiningClasses classes={joining} choices={choices} onChange={setChoices} shiftId={place.shiftId} chosen={!!campusId} loading={loadingClasses} error={shown.class_ids} pending={pending} />
        </div>
        {sameTerm && (
          <p className="flex items-start gap-2 border-t border-border px-4 py-3 text-xs leading-relaxed text-fg-muted">
            <Icon icon={Info} size={15} className="mt-px" />
            Absences of a subject with the same name at the old campus count together with the new class.
          </p>
        )}
      </section>
    </form>
  );
}
