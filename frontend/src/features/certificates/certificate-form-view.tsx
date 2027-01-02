"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CircleExclamationPoint, GraduationCap, User, type IconComponent } from "@/components/icons";
import { useTabBarHidden } from "@/components/layout/tab-bar";
import { Button, Card, Checkbox, ErrorState, Input, PageContainer, PageHeader, PageSkeleton, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { CertificateBadge } from "@/features/students/certificate-fields";
import { ChoiceSelect, Textarea, useLookups } from "@/features/students/shared";
import { certificatesApi, DEGREES, REQUIRED_KEYS, type Calc, type CertificateDetail } from "./api";
import { announceCourses } from "./course-notices";
import { OTHER, PlaceField } from "./place-field";
import { PaymentSection } from "./payments-section";
import { RecordLetters } from "./record-letters";
import { IssuedOneTimeCard } from "./one-time-documents";
import { rowFromServer, rowPayload, ScoresSection, type Row, type Semesters } from "./scores-section";

type Form = Record<string, string>;

const FIELDS = [
  "student_code", "en_surname", "en_given_name", "kh_surname", "kh_given_name", "gender", "date_of_birth", "nationality",
  "place_of_birth_province_id", "place_of_birth_other_en", "place_of_birth_other_kh",
  "current_address_province_id", "current_address_other_en", "current_address_other_kh",
  "batch", "major", "degree", "academic_year", "exam_date", "note",
] as const;

const PLACES = ["place_of_birth", "current_address"] as const;

const SEX = [
  { value: "M", label: "Male · ប្រុស" },
  { value: "F", label: "Female · ស្រី" },
];

// Batches are B1 ... B24; a value typed before this dropdown existed is kept as an extra option so it is not lost.
const BATCHES = Array.from({ length: 24 }, (_, i) => `B${i + 1}`);

const REQUIRED = new Set<string>(REQUIRED_KEYS);
const today = () => new Date().toISOString().slice(0, 10);
const SEMESTERS_OF = { Associate: 4, Bachelor: 8 } as const;

/**
 * The ONE place a certificate's data is typed: details, payment per semester, scores per semester and the two
 * registers. Everything that is calculated (letters, GPA, paid/scored through) comes from the server.
 * Nothing blocks saving: an incomplete record can be saved and finished later.
 */
export function CertificateFormView({ id }: { id?: number }) {
  const record = useRequest((signal) => certificatesApi.get(id as number, signal), ["certificate-record", id], { enabled: !!id });
  return (
    <PageContainer>
      {record.error ? (
        <ErrorState error={record.error} onRetry={record.refetch} />
      ) : id && !record.data ? (
        <PageSkeleton />
      ) : (
        <CertificateForm key={`${id ?? "new"}-${record.data?.updated_at ?? ""}`} record={record.data ?? null} onSaved={record.refetch} />
      )}
    </PageContainer>
  );
}

function CertificateForm({ record, onSaved }: { record: CertificateDetail | null; onSaved: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState<Form>(() =>
    Object.fromEntries(
      FIELDS.map((f) => [
        f,
        // The degree is a choice now: a typed word that is not Associate or Bachelor shows as "not set".
        f === "degree" ? (record?.degree_label ?? "") : f.endsWith("_province_id") ? initialChoice(record, f) : String(record?.[f] ?? (f === "nationality" && !record ? "Khmer" : "")),
      ]),
    ),
  );
  const { data: lookups } = useLookups();
  // The backend grade scale, only to show letter and grade point while typing. Without it the page falls back to the server preview.
  const { data: gradeScale } = useRequest((signal) => certificatesApi.gradeScale(signal), "grade-scale");
  useTabBarHidden(); // the Save bar takes its place
  const [paid, setPaid] = useState<number[]>(record?.paid_semesters ?? []);
  const [transfers, setTransfers] = useState<Record<string, string>>(record?.transferred_from ?? {});
  const [registers, setRegisters] = useState({ in: record?.in_register_in ?? false, out: record?.in_register_out ?? false });
  const [semesters, setSemesters] = useState<Semesters>(() =>
    Object.fromEntries(Object.entries(record?.semesters ?? {}).map(([no, rows]) => [Number(no), rows.map(rowFromServer)])),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [calc, setCalc] = useState<Calc>(record?.calc ?? EMPTY_CALC);
  const [duplicate, setDuplicate] = useState<{ id: number; student_code: string; name: string } | null>(null);

  const degree = form.degree as keyof typeof SEMESTERS_OF | "";
  const max = degree ? SEMESTERS_OF[degree] : 0;

  const set = (key: string) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: "" }));
  };
  const input = (key: string) => ({ value: form[key] ?? "", onChange: (e: { target: { value: string } }) => set(key)(e.target.value), error: errors[key] });

  // "Edit certificate details" links from Outgoing Letters arrive with ?focus=<input id>: scroll to the first missing field.
  useEffect(() => {
    const target = new URLSearchParams(window.location.search).get("focus");
    const el = target ? document.getElementById(target) : null;
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    if (["INPUT", "TEXTAREA", "BUTTON"].includes(el.tagName)) el.focus({ preventScroll: true });
  }, []);

  // A place counts as filled when a province is chosen, or Other has both texts (the server decides again).
  const filled = (key: string) =>
    key === "place_of_birth" || key === "current_address"
      ? form[`${key}_province_id`] !== OTHER
        ? !!form[`${key}_province_id`]
        : !!(form[`${key}_other_en`] ?? "").trim() && !!(form[`${key}_other_kh`] ?? "").trim()
      : !!(form[key] ?? "").trim();
  const done = REQUIRED_KEYS.filter(filled).length;
  const emptyWarn = (key: string) => (REQUIRED.has(key) && !filled(key) ? "border-warning hover:border-warning" : undefined);
  const label = (key: string, text: string): ReactNode => (
    <>
      {text}
      {REQUIRED.has(key) && <span className="ml-0.5 text-warning" aria-hidden="true" title="Needed for certificates">*</span>}
    </>
  );

  // What is sent to the server. Payments and scores are only sent once the degree says how many semesters exist.
  const buildPayload = (previewing: boolean) => {
    const payload: Record<string, unknown> = Object.fromEntries(FIELDS.map((f) => [f, (form[f] ?? "").trim() || null]));
    // The dropdown holds an id, or "other": the server wants the id (or null) and the typed texts separately.
    for (const place of PLACES) {
      const choice = form[`${place}_province_id`] ?? "";
      payload[`${place}_province_id`] = choice && choice !== OTHER ? Number(choice) : null;
      if (choice !== OTHER) payload[`${place}_other_en`] = payload[`${place}_other_kh`] = null;
    }
    payload.in_register_in = registers.in;
    if (max) payload.transferred_from = Object.fromEntries(Object.entries(transfers).filter(([y, v]) => Number(y) <= max / 2 && v.trim()));
    payload.in_register_out = registers.out;
    if (max) {
      payload.paid_semesters = paid.filter((n) => n <= max);
      payload.semesters = Object.fromEntries(
        Object.entries(semesters).filter(([no]) => Number(no) <= max).map(([no, rows]) => [no, rows.map((r) => rowPayload(r, previewing))]),
      );
    }
    return payload;
  };

  // Calculated values for what is on screen right now: same server code as a saved record, nothing is stored.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      certificatesApi
        .preview(buildPayload(true), controller.signal)
        .then((c) => !controller.signal.aborted && setCalc(c))
        .catch(() => undefined); // a half-typed value: keep the last answer
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // buildPayload reads exactly these values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, paid, registers, semesters, transfers, max]);

  // Warn while typing if the Student ID is already on another record (the server enforces it when saving).
  useEffect(() => {
    const code = (form.student_code ?? "").trim();
    if (!code) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      certificatesApi
        .checkCode({ student_code: code, ignore_id: record?.id }, controller.signal)
        .then((existing) => !controller.signal.aborted && setDuplicate(existing))
        .catch(() => undefined);
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [form.student_code, record?.id]);
  const shownDuplicate = (form.student_code ?? "").trim() ? duplicate : null;

  // A NEW record starts from the student already in the system (current batches). Academic year, payments, scores and
  // registers are never filled. Fields the user typed stay; fields this lookup filled are replaced when the ID changes.
  const [prefilledFrom, setPrefilledFrom] = useState<string | null>(null);
  const autoFilled = useRef<Set<string>>(new Set());
  useEffect(() => {
    const code = (form.student_code ?? "").trim();
    if (record || !code) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      certificatesApi
        .fromStudent({ student_code: code }, controller.signal)
        .then((found) => {
          if (controller.signal.aborted) return;
          setPrefilledFrom(found ? code : null);
          if (!found) return;
          setForm((f) => {
            const next = { ...f };
            for (const [key, value] of Object.entries(found)) {
              if (value === null || value === "") continue;
              const typedByHand = (f[key] ?? "").trim() !== "" && !autoFilled.current.has(key);
              if (typedByHand) continue;
              next[key] = String(value);
              autoFilled.current.add(key);
            }
            // A place filled as "Other" by the lookup: the dropdown holds OTHER, not an id.
            for (const place of PLACES) {
              if (found[`${place}_other_en`] && !found[`${place}_province_id`] && autoFilled.current.has(`${place}_other_en`)) next[`${place}_province_id`] = OTHER;
            }
            return next;
          });
        })
        .catch(() => undefined);
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [form.student_code, record]);
  // The ID was changed away from the student that filled the form: the note no longer applies.
  const showPrefillNote = !record && prefilledFrom !== null && prefilledFrom === (form.student_code ?? "").trim();

  const { run, pending, error } = useAsyncAction(
    () => {
      const payload = buildPayload(false);
      return record ? certificatesApi.update(record.id, payload) : certificatesApi.create(payload);
    },
    {
      onSuccess: ({ data: saved, courses }) => {
        toast.success(record ? "Certificate record saved" : "Certificate record added");
        announceCourses(toast, courses);
        if (record) onSaved();
        else router.replace(`/certificates/${saved.id}/edit`);
      },
      onError: (err) => {
        if (!(err instanceof ApiError) || !err.isValidation) return;
        setErrors(Object.fromEntries(Object.entries(err.errors).map(([k, v]) => [k, v[0]])));
        const existing = (err.data as { existing?: typeof duplicate } | null)?.existing;
        if (existing) setDuplicate(existing);
      },
    },
  );
  const formError = error && !(error instanceof ApiError && error.isValidation) ? getErrorMessage(error) : null;
  const errorCount = Object.values(errors).filter(Boolean).length;
  // Row errors arrive as "semesters.3.0.score"; the rows read them as "3.0.score".
  const rowErrors = useMemo(
    () => Object.fromEntries(Object.entries(errors).filter(([k, v]) => v && k.startsWith("semesters.")).map(([k, v]) => [k.slice("semesters.".length), v])),
    [errors],
  );
  const semesterError = errors.semesters || Object.entries(errors).find(([k, v]) => v && /^semesters\.\d+$/.test(k))?.[1];

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void run();
  };

  const english = [form.en_surname, form.en_given_name].map((v) => v?.trim()).filter(Boolean).join(" ");
  const khmer = [form.kh_surname, form.kh_given_name].map((v) => v?.trim()).filter(Boolean).join(" ");
  // The value saved is the major's English name: the server matches the typed major to Academic Setup by name or code.
  // A major typed by hand before this dropdown existed stays selectable (flagged) so saving does not silently erase it.
  const majorOptions = useMemo(() => {
    // Two faculties can each have a major with the same English name. The saved value is that name, so a second
    // option would be indistinguishable (and a duplicate React key): list each name once.
    const seen = new Set<string>();
    const options = (lookups?.majors ?? [])
      .filter((m) => !seen.has(m.name_en.toLowerCase()) && !!seen.add(m.name_en.toLowerCase()))
      .map((m) => ({ value: m.name_en, label: m.name_kh ? `${m.name_en} · ${m.name_kh}` : m.name_en }));
    const current = (form.major ?? "").trim();
    const known = options.some((o) => o.value.toLowerCase() === current.toLowerCase());
    return current && !known && lookups ? [{ value: form.major, label: `${current} (not in setup)` }, ...options] : options;
  }, [lookups, form.major]);
  const legacyMajor = !!lookups && !!(form.major ?? "").trim() && !lookups.majors.some((m) => m.name_en.toLowerCase() === (form.major ?? "").trim().toLowerCase());
  const batchOptions = (BATCHES.includes(form.batch ?? "") || !(form.batch ?? "").trim() ? BATCHES : [form.batch, ...BATCHES]).map((b) => ({ value: b, label: b }));
  const setupArgs = { major: form.major ?? "", degree: form.degree ?? "", batch: form.batch ?? "" };

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <PageHeader
        title={record ? "Edit certificate record" : "Add certificate record"}
        description="Details, payments and scores. Save anytime."
        actions={<CertificateBadge done={done} />}
      />

      {formError && (
        <div role="alert" className="flex items-start gap-3 rounded-lg border border-danger/30 bg-danger-soft p-4 text-sm text-danger-soft-fg">
          <CircleExclamationPoint className="mt-0.5 size-5 shrink-0" />
          <div>
            <p className="font-semibold">Could not save</p>
            <p className="mt-0.5">{formError}</p>
          </div>
        </div>
      )}

      <div>
        <div className="flex min-w-0 flex-col gap-5">
          {/* 1. Student details */}
          <Group title="Student details" icon={User}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="f-en_surname" label={label("en_surname", "English surname")} className={emptyWarn("en_surname")} {...input("en_surname")} />
              <Input id="f-kh_surname" label={label("kh_surname", "នាមត្រកូល · Khmer surname")} className={emptyWarn("kh_surname")} {...input("kh_surname")} />
              <Input id="f-en_given_name" label={label("en_given_name", "English given name")} className={emptyWarn("en_given_name")} {...input("en_given_name")} />
              <Input id="f-kh_given_name" label={label("kh_given_name", "នាមខ្លួន · Khmer given name")} className={emptyWarn("kh_given_name")} {...input("kh_given_name")} />
            </div>
            <div className="rounded-lg bg-surface-muted px-3 py-2 text-sm">
              <span className="text-fg-muted">Full name: </span>
              <span className="font-medium">{english || "—"}</span>
              <span className="text-fg-muted"> · </span>
              <span className="font-medium">{khmer || "—"}</span>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <Input id="f-student_code" label={label("student_code", "Student ID")} className={emptyWarn("student_code")} {...input("student_code")} />
                {showPrefillNote && !shownDuplicate && (
                  <p className="text-xs text-success">Found in Students: details filled in. Please check them. Academic year, payments, scores and registers are still typed by you.</p>
                )}
                {shownDuplicate && (
                  <p role="alert" className="text-xs text-warning">
                    This ID is already on another record: <Link className="font-medium underline" href={`/certificates/${shownDuplicate.id}/edit`} target="_blank" rel="noopener">{shownDuplicate.name || shownDuplicate.student_code}</Link>. It cannot be saved twice.
                  </p>
                )}
              </div>
              <ChoiceSelect id="f-gender" label={label("gender", "Sex")} options={SEX} className={emptyWarn("gender")} value={form.gender ?? ""} onChange={set("gender")} error={errors.gender} />
              <Input id="f-date_of_birth" label={label("date_of_birth", "Date of birth")} type="date" max={today()} className={emptyWarn("date_of_birth")} {...input("date_of_birth")} />
              <Input id="f-nationality" label={label("nationality", "Nationality")} className={emptyWarn("nationality")} {...input("nationality")} />
            </div>

            <div className="grid items-start gap-4 sm:grid-cols-2">
              {PLACES.map((place) => (
                <PlaceField
                  key={place}
                  name={place}
                  label={label(place, place === "place_of_birth" ? "Place of birth · ទីកន្លែងកំណើត" : "Current address · អាសយដ្ឋានបច្ចុប្បន្ន")}
                  provinces={lookups?.provinces}
                  choice={form[`${place}_province_id`] ?? ""}
                  otherEn={form[`${place}_other_en`] ?? ""}
                  otherKh={form[`${place}_other_kh`] ?? ""}
                  onChoice={set(`${place}_province_id`)}
                  onOtherEn={set(`${place}_other_en`)}
                  onOtherKh={set(`${place}_other_kh`)}
                  was={record?.[`${place}_was`] ?? null}
                  missing={!filled(place)}
                  errors={errors}
                />
              ))}
            </div>

            <div className="grid gap-4 sm:grid-cols-4">
              <ChoiceSelect
                id="f-batch"
                label={label("batch", "Batch")}
                emptyLabel="— Not set —"
                options={batchOptions}
                className={emptyWarn("batch")}
                value={form.batch ?? ""}
                onChange={set("batch")}
                error={errors.batch}
              />
              <ChoiceSelect
                id="f-major"
                label={label("major", "Major")}
                emptyLabel="— Not set —"
                options={majorOptions}
                className={emptyWarn("major")}
                value={form.major ?? ""}
                onChange={set("major")}
                error={errors.major}
                hint={legacyMajor ? "Not in Academic Setup. Choose a major from the list." : undefined}
              />
              <ChoiceSelect
                id="f-degree"
                label={label("degree", "Degree")}
                emptyLabel="— Not set —"
                options={DEGREES}
                className={emptyWarn("degree")}
                value={form.degree ?? ""}
                onChange={set("degree")}
                error={errors.degree}
                hint={!form.degree && record?.degree ? `Was typed as “${record.degree}”. Choose Associate or Bachelor.` : undefined}
              />
              <Input id="f-academic_year" label={label("academic_year", "Academic year")} hint="e.g. 2022-2026" className={emptyWarn("academic_year")} {...input("academic_year")} />
              <Input id="f-exam_date" label="Date of comprehensive exam" type="date" hint="Printed on the Provisional Certificate" {...input("exam_date")} />
            </div>
            <p className="text-xs text-fg-muted">
              <span className="font-semibold text-warning" aria-hidden="true">*</span> Needed for certificates.
            </p>
          </Group>

          {/* 2. Payment */}
          {max ? (
            <PaymentSection paid={paid.filter((n) => n <= max)} onChange={setPaid} semesters={max} paidThrough={calc.paid_through} />
          ) : (
            <NeedDegree what="payments and scores" />
          )}

          {/* 3. Scores */}
          {max > 0 && (
            <>
              {semesterError && <p role="alert" className="text-sm text-danger">{semesterError}</p>}
              <ScoresSection
                semesters={semesters}
                onChange={(no: number, rows: Row[]) => {
                  setSemesters((s) => ({ ...s, [no]: rows }));
                  // Row errors are keyed by row position, so after an edit they may point at the wrong row: drop this semester's.
                  setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !k.startsWith(`semesters.${no}.`))));
                }}
                max={max}
                calc={calc}
                gradeScale={gradeScale}
                transfers={transfers}
                onTransferChange={(year, value) => setTransfers((t) => ({ ...t, [year]: value }))}
                setup={setupArgs}
                errors={rowErrors}
              />
            </>
          )}

          {/* 4. Registers */}
          <Card title="Registers · គល់បញ្ជី" description="Tick the register this student is in.">
            <div className="flex flex-col gap-3">
              <Checkbox label="គល់បញ្ជីចូល" checked={registers.in} onCheckedChange={(on) => setRegisters((r) => ({ ...r, in: on }))} />
              <Checkbox
                label="គល់បញ្ជីចេញ"
                checked={registers.out}
                onCheckedChange={(on) => setRegisters((r) => ({ ...r, out: on }))}
              />
            </div>
          </Card>

          <Card title="Note">
            <Textarea id="f-note" label="Note" rows={3} value={form.note ?? ""} onChange={(e) => set("note")(e.target.value)} error={errors.note} />
          </Card>

          {record && <IssuedOneTimeCard issued={record.issued_one_time} />}
          {record && <RecordLetters letters={record.letters} types={record.letter_types} />}
        </div>
      </div>

      <div className="sticky bottom-0 z-20 -mx-3 border-t border-border bg-surface/95 backdrop-blur sm:-mx-6">
        <div className="flex flex-wrap items-center justify-end gap-3 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:[&>button]:flex-1 max-sm:[&>p]:w-full sm:px-6">
          {errorCount > 0 && <p className="mr-auto text-sm text-danger">Check {errorCount} highlighted field{errorCount > 1 ? "s" : ""}.</p>}
          <Button variant="outline" type="button" onClick={() => router.push("/certificates")} disabled={pending}>
            Back to list
          </Button>
          <Button type="submit" loading={pending} loadingText="Saving…">
            {record ? "Save changes" : "Add certificate record"}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** A saved province shows as its id; saved "Other" texts show as Other; otherwise nothing is chosen yet. */
function initialChoice(record: CertificateDetail | null, key: (typeof FIELDS)[number]): string {
  const place = key.replace("_province_id", "") as (typeof PLACES)[number];
  if (record?.[key]) return String(record[key]);
  return record?.[`${place}_other_en`] || record?.[`${place}_other_kh`] ? OTHER : "";
}

const EMPTY_CALC: Calc = {
  paid_through: 0,
  scored_through: 0,
  missing: {},
  documents: [],
  semesters: [],
  cumulative: { gpa: null, credits_completed: 0, credits_graded: 0, rows: 0 },
  letters: null,
};

function NeedDegree({ what }: { what: string }) {
  return (
    <div role="note" className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning-soft p-4 text-sm text-warning-soft-fg">
      <GraduationCap className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <p>
        <span className="font-semibold">Set the degree</span> (Associate or Bachelor) to enter {what}: it decides how many semesters there are.
      </p>
    </div>
  );
}

function Group({ title, icon: GroupIcon, children }: { title: string; icon: IconComponent; children: ReactNode }) {
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <GroupIcon className="size-4 text-fg-muted" aria-hidden="true" />
          {title}
        </span>
      }
    >
      <div className="flex flex-col gap-4">{children}</div>
    </Card>
  );
}
