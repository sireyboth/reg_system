"use client";

import { useState, type FormEvent } from "react";
import { ArrowRight, Hourglass, Icon, Info, TriangleAlert, UserCheck, type IconComponent } from "@/components/icons";
import { Badge, Button, ErrorState, Input, Modal, Select, Skeleton, useToast } from "@/components/ui";
import { todayIso } from "@/features/calendar/events";
import { Callout } from "@/features/exams/ui";
import type { Lookups } from "@/features/students/api";
import { optionName, StatusBadge, Textarea, toOptions } from "@/features/students/shared";
import { StudentPicker, type StudentBrief } from "@/features/students/student-picker";
import { useRequest } from "@/hooks/use-request";
import { cn } from "@/lib/cn";
import { campusTransfersApi, type CampusTransfer, type TransferCampus, type TransferInput, type TransferStudent } from "./api";
import { joins, JoiningClasses, LeavingClasses, PlaceFields, readErrors, Side, termText, type ClassChoices, type Place } from "./transfer-parts";

const FIELDS = ["student_id", "to_campus_id", "to_shift_id", "to_class_group_id", "to_status", "moved_on", "reason", "class_ids"] as const;
type Errors = Partial<Record<(typeof FIELDS)[number] | "form", string>>;
type Step = TransferInput["step"];

export function NewTransferModal({ lookups, campuses, onClose, onCreated }: { lookups: Lookups | undefined; campuses: TransferCampus[]; onClose: () => void; onCreated: (transfer: CampusTransfer) => void }) {
  const toast = useToast();
  const [picked, setPicked] = useState<StudentBrief | null>(null);
  const [step, setStep] = useState<Step>("move_out");
  const [campusId, setCampusId] = useState("");
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Errors>({});

  // Asked again when the campus changes: the answer then has the classes the student can join there.
  const details = useRequest((signal) => campusTransfersApi.student(picked!.id, campusId, signal), { id: picked?.id, campusId }, { enabled: !!picked });
  const student = picked && details.data?.id === picked.id ? details.data : null;
  const ready = !!student && !student.problem && !!lookups;

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      dismissible={!pending}
      title="New campus transfer"
      description="ប្តូរសាខា · The student leaves one campus of the school for another."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="transfer-form" loading={pending} loadingText="Moving…" disabled={!ready || details.loading}>
            {step === "move_out" ? "Move out" : "Move and register"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <StudentPicker
          value={picked}
          onChange={(s) => {
            setPicked(s);
            setCampusId("");
            setErrors({});
          }}
          error={errors.student_id}
          disabled={pending}
        />
        {picked && errors.student_id && <Callout tone="danger" icon={TriangleAlert} title={errors.student_id} />}
        {picked && !student && (details.error ? <ErrorState compact error={details.error} onRetry={details.refetch} /> : <Skeleton className="h-40" />)}
        {student?.problem && <Callout tone="warning" icon={TriangleAlert} title="This student cannot be moved">{student.problem}</Callout>}
        {ready && (
          <TransferFields
            key={student.id}
            student={student}
            lookups={lookups}
            campuses={campuses.filter((c) => c.id !== student.campus_id)}
            step={step}
            onStep={(next) => {
              setStep(next);
              setErrors({});
              // Registering is only possible at an own campus; moving out is possible to any.
              if (next === "complete" && !campuses.some((c) => c.own && String(c.id) === campusId)) setCampusId("");
            }}
            campusId={campusId}
            onCampus={setCampusId}
            loadingClasses={details.loading}
            pending={pending}
            errors={errors}
            onSubmit={async (input) => {
              setPending(true);
              setErrors({});
              try {
                const transfer = await campusTransfersApi.create(input);
                const [name, campus] = [transfer.student.name_en, transfer.to_campus?.name_en];
                if (transfer.state === "waiting") toast.success("Student moved out", { description: `${name} is now waiting to register at ${campus}.` });
                else toast.success("Student moved", { description: `${name} is now at ${campus}.` });
                onCreated(transfer);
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

function TransferFields({
  student,
  lookups,
  campuses,
  step,
  onStep,
  campusId,
  onCampus,
  loadingClasses,
  pending,
  errors: serverErrors,
  onSubmit,
}: {
  student: TransferStudent;
  lookups: Lookups;
  /** Every campus except the student's own. */
  campuses: TransferCampus[];
  step: Step;
  onStep: (step: Step) => void;
  campusId: string;
  onCampus: (id: string) => void;
  loadingClasses: boolean;
  pending: boolean;
  errors: Errors;
  onSubmit: (input: TransferInput) => Promise<void>;
}) {
  // A student who still owes the fee stays Unpaid at the new campus until the office changes it.
  const [place, setPlace] = useState<Place>({ shiftId: student.shift_id ? String(student.shift_id) : "", groupId: "", status: student.status === "unpaid" ? "unpaid" : "campus_move_in" });
  const [movedOn, setMovedOn] = useState(todayIso());
  const [reason, setReason] = useState("");
  const [choices, setChoices] = useState<ClassChoices>({});
  const [errors, setErrors] = useState<Errors>({});
  const shown = { ...serverErrors, ...Object.fromEntries(Object.entries(errors).filter(([, v]) => v)) } as Errors;

  const registers = step === "complete";
  const ownCampuses = campuses.filter((c) => c.own);
  const newCampus = campuses.find((c) => String(c.id) === campusId);
  const joining = campusId && !loadingClasses ? student.joining : [];
  const statusName = (code: string) => optionName(lookups, "term_status", code);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pending || loadingClasses) return;
    const next: Errors = {
      to_campus_id: campusId ? undefined : registers ? "Choose the new campus." : "Choose the campus the student is going to.",
      to_shift_id: !registers || place.shiftId ? undefined : "Choose the shift at the new campus.",
      moved_on: !movedOn ? "Choose the date." : movedOn > todayIso() ? "The move date cannot be in the future." : undefined,
      reason: reason.trim() ? undefined : "Write why the student moves.",
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    const leaving = { student_id: student.id, to_campus_id: Number(campusId), moved_on: movedOn, reason: reason.trim() };
    void onSubmit(
      registers
        ? {
            step: "complete",
            ...leaving,
            to_shift_id: Number(place.shiftId),
            to_class_group_id: place.groupId ? Number(place.groupId) : null,
            to_status: place.status,
            class_ids: joining.filter((c) => joins(c, choices, place.shiftId)).map((c) => c.id),
          }
        : { step: "move_out", ...leaving },
    );
  };

  return (
    <form id="transfer-form" onSubmit={submit} noValidate className="flex flex-col gap-5">
      <fieldset disabled={pending}>
        <legend className="mb-2 text-sm font-medium">Is the student already registered at the new campus?</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <StepChoice icon={Hourglass} title="Not yet" text="Moves out now and waits. The new campus registers them when they come." checked={!registers} onChoose={() => onStep("move_out")} />
          <StepChoice
            icon={UserCheck}
            title="Yes, already registered"
            text={ownCampuses.length ? "Leaves the old campus and starts at the new one at once." : "Only staff who also work for the new campus can do this."}
            checked={registers}
            disabled={!ownCampuses.length}
            onChoose={() => onStep("complete")}
          />
        </div>
      </fieldset>

      <div className="grid items-stretch gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <Side label="Now" campus={student.campus?.name_en ?? "—"} detail={[student.shift?.name_en, student.class_group && `Group ${student.class_group.code ?? student.class_group.name_en}`].filter(Boolean).join(" · ")}>
          <StatusBadge code={student.status} label={statusName(student.status ?? "")} />
          {newCampus && student.status !== "campus_move_out" && (
            <>
              <Icon icon={ArrowRight} size={14} className="text-fg-subtle" />
              <StatusBadge code="campus_move_out" label={statusName("campus_move_out")} />
            </>
          )}
        </Side>
        <span className="hidden place-items-center text-fg-subtle sm:grid">
          <Icon icon={ArrowRight} size={20} />
        </span>
        <Side
          label={registers ? "After the move" : "Going to"}
          campus={newCampus?.name_en ?? "Choose the new campus"}
          detail={newCampus && (registers ? lookups.shifts.find((s) => String(s.id) === place.shiftId)?.name_en : "Not registered yet")}
          muted={!newCampus}
        >
          {newCampus && (registers ? <StatusBadge code={place.status} label={statusName(place.status)} /> : <Badge tone="warning">Waiting</Badge>)}
        </Side>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          id="ct-campus"
          label={registers ? "New campus" : "Going to campus"}
          required
          options={toOptions(registers ? ownCampuses : campuses)}
          value={campusId}
          onValueChange={(v) => {
            onCampus(v);
            setPlace({ ...place, groupId: "" });
            setChoices({});
          }}
          error={shown.to_campus_id}
          disabled={pending}
        />
        <Input id="ct-date" label={registers ? "Move date" : "Move out date"} type="date" required max={todayIso()} value={movedOn} onChange={(e) => setMovedOn(e.target.value)} error={shown.moved_on} disabled={pending} />
        {registers && <PlaceFields lookups={lookups} campusId={campusId} term={termText(student.year_level, student.semester)} value={place} onChange={setPlace} errors={shown} pending={pending} />}
      </div>

      <Textarea
        id="ct-reason"
        label={
          <>
            Reason <span className="text-danger">*</span>
          </>
        }
        rows={2}
        maxLength={500}
        required
        placeholder="e.g. The student moved house and TK is closer."
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
          setErrors((all) => ({ ...all, reason: undefined }));
        }}
        error={shown.reason}
        disabled={pending}
      />

      <section className="rounded-xl border border-border">
        <h3 className="border-b border-border px-4 py-3 text-sm font-semibold">Attendance</h3>
        <div className={cn("grid gap-4 p-4", registers && "sm:grid-cols-2")}>
          <LeavingClasses classes={student.leaving} />
          {registers && <JoiningClasses classes={joining} choices={choices} onChange={setChoices} shiftId={place.shiftId} chosen={!!campusId} loading={loadingClasses} error={shown.class_ids} pending={pending} />}
        </div>
        <p className="flex items-start gap-2 border-t border-border px-4 py-3 text-xs leading-relaxed text-fg-muted">
          <Icon icon={Info} size={15} className="mt-px" />
          {registers
            ? "Old-campus attendance is kept on the report card under “Before moving campus”. Absences of a subject with the same name count together with the new class. Scores already typed stay in the old class, so the new lecturer types their own."
            : "While waiting, the student counts as Campus Move Out, is not Active at any campus and cannot scan attendance. Their attendance so far is kept, and the new class lists are chosen when they register."}
        </p>
      </section>
    </form>
  );
}

function StepChoice({ icon, title, text, checked, disabled, onChoose }: { icon: IconComponent; title: string; text: string; checked: boolean; disabled?: boolean; onChoose: () => void }) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring",
        checked ? "border-primary bg-primary-soft" : "border-border hover:bg-surface-hover",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <input type="radio" name="ct-step" className="sr-only" checked={checked} disabled={disabled} onChange={onChoose} />
      <Icon icon={icon} size={18} className={cn("mt-0.5", checked ? "text-primary" : "text-fg-muted")} />
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-fg-muted">{text}</span>
      </span>
    </label>
  );
}
