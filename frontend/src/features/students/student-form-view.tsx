"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Camera, CalendarDays, CircleExclamationPoint, GraduationCap, ImageOff, MapPin, User, type IconComponent } from "@/components/icons";
import { useTabBarHidden } from "@/components/layout/tab-bar";
import { Button, Card, Checkbox, ErrorState, Input, PageContainer, PageHeader, PageSkeleton, useToast } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { idCardsApi } from "@/features/id-cards/api";
import { prepareCardPhoto } from "@/features/id-cards/check-photo";
import { PhotoError } from "@/features/id-cards/shrink-photo";
import { studentsApi, type Lookups, type StudentDetail } from "./api";
import { SECTION_ID, type CertificateSection } from "./certificate-fields";
import { ChoiceSelect, codeOptions, fixedOptions, Textarea, toOptions, useLookups } from "./shared";

type Form = Record<string, string>;

/** Required on the form (matches StudentRequest on the server). */
const REQUIRED: Record<string, string> = {
  student_code: "ID",
  name_kh: "Khmer name",
  name_en: "English name",
  gender: "Sex",
  date_of_birth: "Date of birth",
  batch_id: "Batch",
  degree_type_id: "Degree type",
  shift_id: "Shift",
  major_id: "Major",
  campus_id: "Campus",
  intake_id: "Intake",
  status: "Status",
  registered_at: "Register date",
};

/** The full names are built from surname + given name, so their error points at those fields. */
const NAME_MESSAGE = "Fill in the surname and given name.";

/** The four fields the full names are built from, and which full name each one feeds. */
const NAME_PARTS = {
  name_en: ["en_surname", "en_given_name"],
  name_kh: ["kh_surname", "kh_given_name"],
} as const;

/**
 * Imported students only have a full name. Split it at the first space (Khmer and English names both put the
 * family name first), the same rule as StudentPrefill on the server. A one-word name is not split: staff see
 * the gap instead of a wrong guess.
 */
function splitFullName(full: string): [surname: string, givenName: string] | null {
  const [surname, ...rest] = full.trim().split(/\s+/);
  return rest.length > 0 ? [surname, rest.join(" ")] : null;
}

/** Fills surname + given name from the full name when both are blank. Returns true if anything was filled. */
function fillNameParts(form: Form): boolean {
  let filled = false;
  for (const [full, [surnameKey, givenKey]] of Object.entries(NAME_PARTS)) {
    if (form[surnameKey] || form[givenKey]) continue;
    const parts = splitFullName(form[full] ?? "");
    if (!parts) continue;
    [form[surnameKey], form[givenKey]] = parts;
    filled = true;
  }
  return filled;
}

/** Form-only flag (never sent): the name parts were split from the full name and staff should check them. */
const NAMES_SUGGESTED = "names_suggested";

const EDUCATION = ["high_school", "track", "exam_result", "exam_year", "certificate_no", "grade", "overall_score"];
const TRANSFER = ["from_school", "old_major", "new_major_id", "entry_year_level", "entry_semester", "note"];

/** Optional first scholarship on Add student (more are added on the profile's Scholarships tab). */
type ScholarshipForm = {
  source: string;
  discount: string;
  scholarship_type: string;
  year_level: string;
  semester: string;
  approved_at: string;
  note: string;
};
const EMPTY_SCHOLARSHIP: ScholarshipForm = { source: "", discount: "", scholarship_type: "", year_level: "", semester: "", approved_at: "", note: "" };

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const today = () => new Date().toISOString().slice(0, 10);

function initialForm(student: StudentDetail | null, lookups: Lookups | undefined): Form {
  if (!student) {
    return {
      nationality: "Khmer",
      status: lookups?.options.student_status[0]?.code ?? "",
      registered_at: today(),
      campus_id: lookups?.campuses.length === 1 ? String(lookups.campuses[0].id) : "",
      year_level: "1",
      semester: "1",
      term_status: "active",
      academic_year_id: str(lookups?.academic_years.find((y) => y.is_current)?.id),
    };
  }

  const form: Form = {};
  const fields = [
    "student_code", "name_kh", "name_en", "en_surname", "en_given_name", "kh_surname", "kh_given_name", "academic_year", "gender", "date_of_birth", "batch_id", "degree_type_id", "shift_id", "major_id",
    "campus_id", "intake_id", "status", "registered_at", "class_group_id", "nationality", "phone", "father_phone",
    "mother_phone", "parent_telegram", "place_of_birth_en", "place_of_birth_kh", "current_address_en", "current_address_kh", "occupation", "marital_status", "absent_option_id", "paid_option_id", "account_approval_option_id", "account_approved_at", "note",
  ] as const;
  for (const f of fields) form[f] = str(student[f]);
  // The old single-column names still count until staff retype them (same rule as the letter snapshot).
  form.en_surname ||= str(student.surname);
  form.en_given_name ||= str(student.given_name);
  if (fillNameParts(form)) form[NAMES_SUGGESTED] = "1";
  form.faculty_id = str(student.faculty?.id);
  for (const f of EDUCATION) form[`previous_education.${f}`] = str(student.previous_education?.[f as keyof typeof student.previous_education]);
  for (const f of TRANSFER) form[`transfer.${f}`] = str(student.transfer?.[f as keyof typeof student.transfer]);
  return form;
}

/** Flat form → API payload: "a.b" keys become nested objects, "" becomes null. */
function toPayload(form: Form, isEdit: boolean, statusChanged: boolean) {
  const skip = new Set(["faculty_id", NAMES_SUGGESTED]);
  if (isEdit) ["year_level", "semester", "academic_year_id", "term_status"].forEach((k) => skip.add(k));
  if (!statusChanged) ["status_reason", "status_effective_date"].forEach((k) => skip.add(k));

  const payload: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(form)) {
    if (skip.has(key)) continue;
    const value = raw.trim() === "" ? null : raw.trim();
    const [head, tail] = key.split(".");
    if (tail) payload[head] = { ...((payload[head] as object) ?? {}), [tail]: value };
    else payload[key] = value;
  }
  if (!isEdit && !form.year_level) payload.semester = null;
  return payload;
}

export function StudentFormView({ id }: { id?: number }) {
  const lookups = useLookups();
  const student = useRequest((signal) => studentsApi.get(id as number, signal), ["student", id], { enabled: !!id });

  const loading = lookups.loading || (!!id && student.loading);
  const error = lookups.error ?? student.error;

  return (
    <PageContainer width="default">
      {error ? (
        <ErrorState error={error} onRetry={() => (lookups.error ? lookups.refetch() : student.refetch())} />
      ) : loading || !lookups.data || (id && !student.data) ? (
        <PageSkeleton />
      ) : (
        <StudentForm key={id ?? "new"} lookups={lookups.data} student={student.data ?? null} />
      )}
    </PageContainer>
  );
}

function StudentForm({ lookups, student }: { lookups: Lookups; student: StudentDetail | null }) {
  useTabBarHidden(); // the Save bar takes its place
  const router = useRouter();
  const toast = useToast();
  const isEdit = !!student;
  const { can } = useAuth();
  const canPhoto = can("id-cards.update");
  const [form, setForm] = useState<Form>(() => initialForm(student, lookups));
  // New ID card photo, uploaded together with Save.
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [scholarship, setScholarship] = useState<ScholarshipForm>(EMPTY_SCHOLARSHIP);
  const [scholarshipApproved, setScholarshipApproved] = useState(false);
  const setSch = (key: keyof ScholarshipForm) => (value: string) => setScholarship((s) => ({ ...s, [key]: value }));

  const set = (key: string) => (value: string) => {
    setForm((f) => {
      const next = { ...f, [key]: value };
      // Choosing a faculty narrows the majors; a major from another faculty is cleared.
      if (key === "faculty_id" && f.major_id && !lookups.majors.some((m) => String(m.id) === f.major_id && String(m.faculty_id) === value)) {
        next.major_id = "";
      }
      if (key === "major_id" && value) {
        next.faculty_id = String(lookups.majors.find((m) => String(m.id) === value)?.faculty_id ?? f.faculty_id ?? "");
      }
      // The full names follow surname + given name, so the name is typed once. If both parts are emptied
      // the old full name is left alone rather than blanked.
      for (const [full, parts] of Object.entries(NAME_PARTS)) {
        if ((parts as readonly string[]).includes(key)) {
          const joined = parts.map((p) => (next[p] ?? "").trim()).filter(Boolean).join(" ");
          if (joined) next[full] = joined;
        }
      }
      return next;
    });
    setErrors((e) => ({ ...e, [key]: "" }));
  };
  const input = (key: string) => ({
    value: form[key] ?? "",
    onChange: (e: { target: { value: string } }) => set(key)(e.target.value),
    error: errors[key],
  });
  const select = (key: string) => ({ value: form[key] ?? "", onChange: set(key), error: errors[key] });

  const statusChanged = isEdit && (form.status ?? "") !== (student?.status ?? "");

  // "Edit student" links from other pages arrive with ?focus=<input or section id>: scroll there once.
  useEffect(() => {
    const target = new URLSearchParams(window.location.search).get("focus");
    const el = target ? document.getElementById(target) : null;
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    if (["INPUT", "TEXTAREA", "BUTTON"].includes(el.tagName)) el.focus({ preventScroll: true });
  }, []);

  // The bilingual detail fields stay on the student, but certificates are typed on the Certificates page now,
  // so they no longer carry "needed for certificates" warnings. cert() / emptyWarn() keep the field markup unchanged.
  const emptyWarn = (inputId: string): string | undefined => {
    void inputId;
    return undefined;
  };
  const cert = (inputId: string, text: string): ReactNode => {
    void inputId;
    return text;
  };

  const batch = lookups.batches.find((b) => String(b.id) === form.batch_id);
  const degree = lookups.degree_types.find((d) => String(d.id) === form.degree_type_id);
  // Bachelor runs 4 years, Associate 2: the degree type's own length wins when it is set.
  const programYears = degree?.duration_years ?? (/associate/i.test(degree?.name_en ?? "") ? 2 : 4);
  const fillAcademicYear = () => {
    if (batch?.start_year) set("academic_year")(`${batch.start_year}-${batch.start_year + programYears}`);
  };

  const majors = useMemo(
    () => lookups.majors.filter((m) => !form.faculty_id || String(m.faculty_id) === form.faculty_id),
    [lookups.majors, form.faculty_id],
  );
  const years = Array.from({ length: lookups.max_year_level }, (_, i) => ({ value: String(i + 1), label: `Year ${i + 1}` }));
  const semesters = Array.from({ length: lookups.semesters_per_year }, (_, i) => ({ value: String(i + 1), label: `Semester ${i + 1}` }));

  const { run, pending, error } = useAsyncAction(
    async () => {
      const payload = toPayload(form, isEdit, statusChanged);
      const saved = student ? await studentsApi.update(student.id, payload) : await studentsApi.create(payload);
      if (!isEdit && scholarship.source) {
        try {
          await studentsApi.saveScholarship(saved.id, {
            ...Object.fromEntries(Object.entries(scholarship).map(([k, v]) => [k, v.trim() || null])),
            is_approved: scholarshipApproved,
          });
        } catch (err) {
          // The student exists now: say so (saving again would hit the duplicate rule) and let staff add it on the profile.
          toast.error("Student added, but the scholarship could not be saved", {
            description: `${getErrorMessage(err)} Add it on the Scholarships tab.`,
          });
        }
      }
      if (photo) {
        try {
          await idCardsApi.uploadPhoto(saved.id, photo);
        } catch (err) {
          throw new Error(`The student was saved, but the photo could not be uploaded: ${getErrorMessage(err)}`);
        }
      }
      return saved;
    },
    {
      onSuccess: (saved) => {
        toast.success(isEdit ? "Student updated" : "Student added", { description: `${saved.student_code} · ${saved.name_en}` });
        router.push(`/students/${saved.id}`);
      },
      onError: (err) => {
        if (err instanceof ApiError && err.isValidation) {
          setErrors(Object.fromEntries(Object.entries(err.errors).map(([k, v]) => [k, v[0]])));
        }
      },
    },
  );

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const missing: Record<string, string> = {};
    for (const [key, label] of Object.entries(REQUIRED)) {
      if (!form[key]?.trim()) missing[key] = key in NAME_PARTS ? NAME_MESSAGE : `${label} is required.`;
    }
    setErrors(missing);
    if (Object.keys(missing).length === 0) void run();
    else document.getElementById(`f-${Object.keys(missing)[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  // The duplicate-registration rule is the most important message: show it on top as well.
  const duplicate = errors.student_code?.includes("already registered") ? errors.student_code : null;
  const errorCount = Object.values(errors).filter(Boolean).length;
  const formError =
    error && !(error instanceof ApiError && error.isValidation) ? getErrorMessage(error) : null;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <PageHeader
        title={isEdit ? `Edit ${student.name_en}` : "Add student"}
        description={
          isEdit
            ? `ID ${student.student_code}`
            : "Fields marked * are required. Everything else can be filled in later."
        }
      />

      {(duplicate || formError) && (
        <div role="alert" className="flex items-start gap-3 rounded-lg border border-danger/30 bg-danger-soft p-4 text-sm text-danger-soft-fg">
          <CircleExclamationPoint className="mt-0.5 size-5 shrink-0" />
          <div>
            <p className="font-semibold">{duplicate ? "This registration already exists" : "Could not save"}</p>
            <p className="mt-0.5">{duplicate ?? formError}</p>
          </div>
        </div>
      )}

      {canPhoto && (
        <PhotoSection
          current={student?.photo_url ?? null}
          file={photo}
          error={photoError}
          onPick={async (picked) => {
            setPhotoError(null);
            if (!picked) return;
            try {
              setPhoto(await prepareCardPhoto(picked));
            } catch (err) {
              setPhoto(null);
              setPhotoError(err instanceof PhotoError ? err.message : "This photo could not be opened. Please choose a JPG or PNG image.");
            }
          }}
          onUndo={() => setPhoto(null)}
          disabled={pending}
        />
      )}

      <Section title="Student" description="Identity and registration.">
        <Input id="f-student_code" label={cert("f-student_code", "ID")} required autoFocus={!isEdit} hint="Missing zeros are added for you: 26712 is saved as 0026712." {...input("student_code")} />
        <ChoiceSelect id="f-status" label="Status" required options={codeOptions(lookups, "student_status")} {...select("status")} />
        <Input id="f-registered_at" label="Date register" type="date" required {...input("registered_at")} />
        {statusChanged && (
          <>
            <Input id="f-status_reason" label="Reason for status change" containerClassName="sm:col-span-2" {...input("status_reason")} />
            <Input id="f-status_effective_date" label="Status effective date" type="date" {...input("status_effective_date")} />
          </>
        )}
      </Section>

      <CertSection section="name" title="Name" icon={User}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input id="f-en_surname" label={cert("f-en_surname", "Surname")} className={emptyWarn("f-en_surname")} {...input("en_surname")} />
          <Input id="f-kh_surname" label={cert("f-kh_surname", "នាមត្រកូល")} className={emptyWarn("f-kh_surname")} {...input("kh_surname")} />
          <Input id="f-en_given_name" label={cert("f-en_given_name", "Given name")} className={emptyWarn("f-en_given_name")} {...input("en_given_name")} />
          <Input id="f-kh_given_name" label={cert("f-kh_given_name", "នាមខ្លួន")} className={emptyWarn("f-kh_given_name")} {...input("kh_given_name")} />
        </div>
        {form[NAMES_SUGGESTED] && (
          <p className="text-xs text-fg-muted">Surname and given name were filled in from the full name. Check them, then save to keep them.</p>
        )}
        {/* The full names (kept for lists and search) are built from the four fields above, so they are not typed twice. */}
        <div id="f-name_en" className="rounded-lg bg-surface-muted px-3 py-2 text-sm">
          <span className="text-fg-muted">Full name: </span>
          <span className="font-medium">{form.name_en || "—"}</span>
          <span className="text-fg-muted"> · </span>
          <span id="f-name_kh" className="font-medium">{form.name_kh || "—"}</span>
          {(errors.name_en || errors.name_kh) && <p role="alert" className="mt-1 text-xs text-danger">{errors.name_en || errors.name_kh}</p>}
        </div>
      </CertSection>

      <CertSection section="birth" title="Birth and identity" icon={CalendarDays}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input id="f-date_of_birth" label={cert("f-date_of_birth", "Date of birth")} type="date" required max={today()} className={emptyWarn("f-date_of_birth")} {...input("date_of_birth")} />
          <ChoiceSelect id="f-gender" label={cert("f-gender", "Sex")} required options={fixedOptions(lookups.genders)} className={emptyWarn("f-gender")} {...select("gender")} />
          <Input id="f-nationality" label={cert("f-nationality", "Nationality")} className={emptyWarn("f-nationality")} {...input("nationality")} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input id="f-place_of_birth_en" label={cert("f-place_of_birth_en", "Place of birth")} className={emptyWarn("f-place_of_birth_en")} {...input("place_of_birth_en")} />
          <Input id="f-place_of_birth_kh" label="ទីកន្លែងកំណើត" {...input("place_of_birth_kh")} />
        </div>
      </CertSection>

      <CertSection section="address" title="Current address" icon={MapPin}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Textarea id="f-current_address_en" label={cert("f-current_address_en", "Address")} rows={2} className={cn("min-h-[4.5rem]", emptyWarn("f-current_address_en"))} value={form.current_address_en ?? ""} onChange={(e) => set("current_address_en")(e.target.value)} error={errors.current_address_en} />
          <Textarea id="f-current_address_kh" label="អាសយដ្ឋានបច្ចុប្បន្ន" rows={2} className="min-h-[4.5rem]" value={form.current_address_kh ?? ""} onChange={(e) => set("current_address_kh")(e.target.value)} error={errors.current_address_kh} />
        </div>
      </CertSection>

      <CertSection section="study" title="Study" icon={GraduationCap}>
        <div className="grid gap-4 sm:grid-cols-3">
          <ChoiceSelect id="f-batch_id" label={cert("f-batch_id", "Batch")} required options={lookups.batches.map((b) => ({ value: String(b.id), label: b.code ?? b.name_en }))} className={emptyWarn("f-batch_id")} {...select("batch_id")} />
          <ChoiceSelect id="f-major_id" label={cert("f-major_id", "Major")} required options={toOptions(majors)} className={emptyWarn("f-major_id")} {...select("major_id")} />
          <ChoiceSelect id="f-degree_type_id" label={cert("f-degree_type_id", "Degree")} required options={toOptions(lookups.degree_types)} className={emptyWarn("f-degree_type_id")} {...select("degree_type_id")} />
        </div>
        <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
          <Input
            id="f-academic_year"
            label={cert("f-academic_year", "Academic year")}
            hint={batch && !batch.start_year ? "This batch has no start year, so it cannot be filled in automatically." : `For example 2022-2026. "Fill from batch" adds ${programYears} years to the batch start year.`}
            className={emptyWarn("f-academic_year")}
            {...input("academic_year")}
          />
          <Button type="button" variant="outline" className="sm:mt-[1.65rem]" onClick={fillAcademicYear} disabled={!batch?.start_year}>
            Fill from batch
          </Button>
        </div>
      </CertSection>

      <Section title="Class and campus" description="The same ID, major and batch cannot be registered twice.">
        <ChoiceSelect id="f-faculty_id" label="Faculty" emptyLabel="Any faculty" hint="Narrows the majors in the Study section." options={toOptions(lookups.faculties)} {...select("faculty_id")} />
        <ChoiceSelect id="f-shift_id" label="Shift" required options={toOptions(lookups.shifts, true)} {...select("shift_id")} />
        <ChoiceSelect id="f-campus_id" label="Campus" required hint={isEdit ? "Only to correct a mistake. For a student who really moves, use Campus Transfer: it keeps the history." : undefined} options={toOptions(lookups.campuses)} {...select("campus_id")} />
        <ChoiceSelect id="f-intake_id" label="Intake" required options={toOptions(lookups.intakes)} {...select("intake_id")} />
        <ChoiceSelect id="f-class_group_id" label="Group" options={toOptions(lookups.class_groups)} {...select("class_group_id")} />
        {!isEdit && (
          <>
            <ChoiceSelect id="f-year_level" label="Starts in year" emptyLabel="— Not yet —" options={years} {...select("year_level")} />
            <ChoiceSelect id="f-semester" label="Semester" options={semesters} {...select("semester")} />
            <ChoiceSelect id="f-term_status" label="Semester status" options={codeOptions(lookups, "term_status")} {...select("term_status")} />
            <ChoiceSelect id="f-academic_year_id" label="Academic year" options={toOptions(lookups.academic_years)} {...select("academic_year_id")} />
          </>
        )}
      </Section>

      <Section title="Contact & personal">
        <Input id="f-phone" label="Personal phone" inputMode="tel" {...input("phone")} />
        <Input id="f-father_phone" label="Father's phone" inputMode="tel" {...input("father_phone")} />
        <Input id="f-mother_phone" label="Mother's phone" inputMode="tel" {...input("mother_phone")} />
        <Input id="f-parent_telegram" label="Parent's Telegram" placeholder="012 345 678 or @username" hint="Where the office sends the attendance record when the parent asks." {...input("parent_telegram")} />
        <Input id="f-occupation" label="Occupation · មុខរបរ" {...input("occupation")} />
        <ChoiceSelect id="f-marital_status" label="Family status · ស្ថានភាពគ្រួសារ" options={fixedOptions(lookups.marital_statuses)} {...select("marital_status")} />
        <ChoiceSelect id="f-absent_option_id" label="Absent" options={toOptions(lookups.options.absent)} {...select("absent_option_id")} />
        <ChoiceSelect id="f-paid_option_id" label="PAID From ACC" options={toOptions(lookups.options.paid_from_acc)} {...select("paid_option_id")} />
        <ChoiceSelect id="f-account_approval_option_id" label="Account Approved · Dro/Deff/Move/Out/Graduate" options={toOptions(lookups.options.account_approval)} {...select("account_approval_option_id")} />
        <Input id="f-account_approved_at" label="Account approved date" type="date" {...input("account_approved_at")} />
      </Section>

      {isEdit ? (
        <Card title="Scholarships · អាហារូបករណ៍" description="Manage scholarships on the profile." />
      ) : (
        <Section title="Scholarship · អាហារូបករណ៍" description="Optional. Choose where it comes from to add one; more can be added later on the profile.">
          <ChoiceSelect id="f-sch-source" label="From" emptyLabel="— No scholarship —" options={fixedOptions(lookups.scholarship_sources)} value={scholarship.source} onChange={setSch("source")} />
          {scholarship.source && (
            <>
              <Input id="f-sch-discount" label="Discount" hint="e.g. 15%, 720$, SHIFT" value={scholarship.discount} onChange={(e) => setSch("discount")(e.target.value)} />
              <Input id="f-sch-type" label="Type" hint="Grade, Chairman, GOV…" value={scholarship.scholarship_type} onChange={(e) => setSch("scholarship_type")(e.target.value)} />
              <ChoiceSelect id="f-sch-year" label="Year" options={years} value={scholarship.year_level} onChange={setSch("year_level")} />
              <ChoiceSelect id="f-sch-sem" label="Semester" options={semesters} value={scholarship.semester} onChange={setSch("semester")} />
              <Input id="f-sch-approved-at" label="Approved date" type="date" value={scholarship.approved_at} onChange={(e) => setSch("approved_at")(e.target.value)} />
              <div className="flex items-end pb-2">
                <Checkbox label="Approved" checked={scholarshipApproved} onCheckedChange={setScholarshipApproved} />
              </div>
              <Input id="f-sch-note" label="Scholarship note" containerClassName="sm:col-span-2" value={scholarship.note} onChange={(e) => setSch("note")(e.target.value)} />
            </>
          )}
        </Section>
      )}

      <Section title="High school · មកពីវិទ្យាល័យ">
        <Input id="f-pe-school" label="High school" containerClassName="sm:col-span-2" {...input("previous_education.high_school")} />
        <ChoiceSelect id="f-pe-track" label="Stream · ប្រភេទថ្នាក់" options={fixedOptions(lookups.high_school_tracks)} {...select("previous_education.track")} />
        <ChoiceSelect id="f-pe-result" label="Result · ជាប់/ធ្លាក់" options={fixedOptions(lookups.exam_results)} {...select("previous_education.exam_result")} />
        <Input id="f-pe-year" label="Exam year · ឆ្នាំ" inputMode="numeric" {...input("previous_education.exam_year")} />
        <Input id="f-pe-cert" label="Certificate no. · លេខសញ្ញាបត្រ" {...input("previous_education.certificate_no")} />
        <ChoiceSelect id="f-pe-grade" label="Grade · និន្ទេស" options={lookups.exam_grades.map((g) => ({ value: g, label: g }))} {...select("previous_education.grade")} />
        <Input id="f-pe-score" label="Overall score · លំដាប់ពិន្ទុរួម" {...input("previous_education.overall_score")} />
      </Section>

      <Section title="Transfer · ផ្ទេរ" description="Only for students coming from another school or major.">
        <Input id="f-tr-school" label="From school · មកពីសាលា" {...input("transfer.from_school")} />
        <Input id="f-tr-old" label="Old major · ជំនាញចាស់" {...input("transfer.old_major")} />
        <ChoiceSelect id="f-tr-new" label="New major · ជំនាញថ្មី" options={toOptions(lookups.majors)} {...select("transfer.new_major_id")} />
        <ChoiceSelect id="f-tr-year" label="Enters year · ឆ្នាំទី" options={years} {...select("transfer.entry_year_level")} />
        <ChoiceSelect id="f-tr-sem" label="Enters semester · ឆមាសទី" options={semesters} {...select("transfer.entry_semester")} />
        <Input id="f-tr-note" label="Transfer note" {...input("transfer.note")} />
      </Section>

      <Section title="Notes">
        <Textarea
          id="f-note"
          label="All information about the student"
          rows={4}
          className="sm:col-span-3"
          value={form.note ?? ""}
          onChange={(e) => set("note")(e.target.value)}
          error={errors.note}
        />
      </Section>

      <div className="sticky bottom-0 z-20 -mx-3 border-t border-border bg-surface/95 backdrop-blur sm:-mx-6">
        <div className="flex flex-wrap items-center justify-end gap-3 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:[&>button]:flex-1 max-sm:[&>p]:w-full sm:px-6">
          {errorCount > 0 && <p className="mr-auto text-sm text-danger">Check {errorCount} highlighted field{errorCount > 1 ? "s" : ""}.</p>}
          <Button variant="outline" type="button" onClick={() => router.back()} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" loading={pending} loadingText="Saving…">
            {isEdit ? "Save changes" : "Add student"}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** ID card photo: the current one and a new one to upload with Save (large photos are shrunk). */
function PhotoSection({
  current,
  file,
  error,
  onPick,
  onUndo,
  disabled,
}: {
  current: string | null;
  file: File | null;
  error: string | null;
  onPick: (file: File | undefined) => void;
  onUndo: () => void;
  disabled: boolean;
}) {
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  // The saved photo's link can fail (file lost from storage): show the empty box and say so.
  const [broken, setBroken] = useState(false);
  const shown = preview ?? (broken ? null : current);

  return (
    <Card title="ID card photo" description="Shown on the student's ID card. A new photo is uploaded when you save.">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-32 w-24 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-surface-muted">
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element -- stored photo or local preview
            <img src={shown} alt="ID card photo" className="h-full w-full object-cover" onError={() => !preview && setBroken(true)} />
          ) : (
            <ImageOff size={22} className="text-fg-subtle" aria-hidden="true" />
          )}
        </div>
        <div className="space-y-2">
          <label className="inline-flex">
            <span className={`inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-surface-muted ${disabled ? "pointer-events-none opacity-50" : ""}`}>
              <Camera size={16} aria-hidden="true" />
              {current || file ? "Change photo" : "Choose photo"}
            </span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={disabled}
              onChange={(e) => {
                onPick(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          {file ? (
            <p className="text-xs text-fg-muted">
              New photo ready, saved with the student.{" "}
              <button type="button" className="font-medium text-primary hover:underline" onClick={onUndo}>
                Keep the old one
              </button>
            </p>
          ) : (
            <p className={`text-xs ${broken ? "text-warning" : "text-fg-muted"}`}>
              {broken
                ? "The saved photo could not be loaded (the file is missing). Please upload it again."
                : current
                  ? "Face the camera, plain light background."
                  : "No photo yet: the card cannot be printed without one."}
            </p>
          )}
          {error && <p role="alert" className="text-xs text-danger">{error}</p>}
        </div>
      </div>
    </Card>
  );
}

/** One group of certificate fields: heading with icon, and an id so "Edit" links can scroll to it. */
function CertSection({ section, title, icon: SectionIcon, children }: { section: CertificateSection; title: string; icon: IconComponent; children: ReactNode }) {
  return (
    <Card
      id={SECTION_ID[section]}
      className="scroll-mt-24"
      title={
        <span className="flex items-center gap-2">
          <SectionIcon className="size-4 text-fg-muted" aria-hidden="true" />
          {title}
        </span>
      }
    >
      <div className="flex flex-col gap-4">{children}</div>
    </Card>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card title={title} description={description}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </Card>
  );
}
