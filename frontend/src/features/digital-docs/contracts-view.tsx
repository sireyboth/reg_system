"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { CalendarDays, FilePenLine, Paperclip, Plus, Printer, Sparkles, Trash2, TriangleAlert, Upload, X } from "@/components/icons";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  ConfirmationDialog,
  Drawer,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  PageContainer,
  Pagination,
  SearchInput,
  Select,
  Skeleton,
  useToast,
} from "@/components/ui";
import { ExamHero, SegmentedTabs, StatCard, useExamAccent } from "@/features/exams/ui";
import { PhotoError, shrinkPhoto } from "@/features/id-cards/shrink-photo";
import { studentsApi } from "@/features/students/api";
import { Textarea } from "@/features/students/shared";
import { StudentLine, StudentPicker, type StudentBrief } from "@/features/students/student-picker";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { fileSize } from "./api";
import { ContractPreview } from "./contract-print-view";
import { ExportButton } from "./export-button";
import { contractPrintPath, contractsApi, type ContractFormStudent, type ContractStudent, type StudentContract } from "./contracts-api";
import { todayIso } from "./request-meta";

const PAGE_SIZE = 20;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const FILE_TYPES = ["application/pdf", "image/jpeg", "image/png"];
/** Year 1–5 and semester 1–2, as on the registrar's sheet (Y1S1 … Y5S2). */
const YEAR_OPTIONS = [1, 2, 3, 4, 5].map((y) => ({ value: String(y), label: `Year ${y}` }));
const SEMESTER_OPTIONS = [1, 2].map((s) => ({ value: String(s), label: `Semester ${s}` }));
const GENDERS: Record<string, string> = { M: "Male", F: "Female" };

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const formatDate = (iso: string | null) => (iso ? dateFormat.format(new Date(iso.length === 10 ? `${iso}T00:00:00` : iso)) : "");

const brief = (id: number, s: ContractStudent): StudentBrief => ({
  id,
  student_code: s.student_code,
  name_en: s.name_en,
  name_kh: s.name_kh,
  major: s.major?.name_en,
  batch: s.batch?.code || s.batch?.name_en,
});

/**
 * Digital Docs > Contract (staff only): the student contracts (កិច្ចសន្យានិស្សិត). Staff pick a student,
 * whose details come from the student record, add the year, the two texts and the score record, then
 * print the contract for the student to sign. One contract per student ID unless a special case.
 */
export function ContractsView() {
  useExamAccent();
  const { can } = useAuth();
  const [search, setSearch] = useState("");
  const [special, setSpecial] = useState(false);
  const [page, setPage] = useState(1);
  // The contract shown in the drawer (kept whole, so a just-made one opens before the list reloads).
  const [opened, setOpened] = useState<StudentContract | null>(null);
  const [creating, setCreating] = useState(false);

  const query = { search, special, page, per_page: PAGE_SIZE };
  const { data, loading, error, refetch } = useRequest((signal) => contractsApi.list(query, signal), query);
  const rows = data?.data;
  const counts = data?.counts;

  return (
    <PageContainer>
      <ExamHero
        eyebrow={<Badge tone="neutral">Digital Docs</Badge>}
        title="Contract"
        chips={<span className="text-sm text-fg-muted">កិច្ចសន្យានិស្សិត · Pick a student, fill in the terms, print it for the student to sign.</span>}
        actions={
          <>
            {can("contracts.export") && <ExportButton disabled={!data?.meta.total} onExport={() => contractsApi.export({ search, special })} />}
            {can("contracts.create") && (
              <Button leftIcon={Plus} onClick={() => setCreating(true)}>
                New contract
              </Button>
            )}
          </>
        }
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <StatCard icon={FilePenLine} tone="blue" label="Contracts" value={counts?.total ?? 0} />
        <StatCard icon={CalendarDays} tone="green" label="This month" value={counts?.this_month ?? 0} delay={40} />
        <StatCard icon={Sparkles} tone="orange" label="Special cases" value={counts?.special ?? 0} delay={80} />
      </div>

      <Card flush>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput
            className="sm:max-w-xs"
            placeholder="Search ID, name or contract no…"
            loading={loading && !!search}
            onSearch={(value) => {
              setSearch(value);
              setPage(1);
            }}
          />
          <SegmentedTabs
            items={[
              { id: "all" as const, label: "All" },
              { id: "special" as const, label: `Special cases${counts ? ` (${counts.special})` : ""}` },
            ]}
            value={special ? "special" : "all"}
            onChange={(value) => {
              setSpecial(value === "special");
              setPage(1);
            }}
          />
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
            icon={FilePenLine}
            title={search ? "No matching contracts" : special ? "No special cases" : "No contracts yet"}
            description={search ? `Nothing matches “${search}”.` : special ? undefined : "Make the first one with New contract."}
            className="py-10"
          />
        )}

        {rows && rows.length > 0 && (
          <ul className={cn("divide-y divide-border transition-opacity", loading && "opacity-60")}>
            {rows.map((contract) => (
              <li key={contract.id}>
                <button
                  type="button"
                  onClick={() => setOpened(contract)}
                  className="flex w-full flex-col gap-2 p-4 text-left transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <StudentLine student={brief(contract.student_id, contract.student)} />
                    <p className="mt-1.5 line-clamp-1 pl-11 text-sm text-fg-muted">{contract.promise}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3 pl-11 sm:flex-col sm:items-end sm:pl-0">
                    {contract.is_special && <Badge tone="warning">Special case</Badge>}
                    <span className="text-xs text-fg-muted">
                      <span className="font-mono tabular-nums">{contract.reference}</span> · {formatDate(contract.contract_date)}
                    </span>
                  </div>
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
        <ContractDrawer
          contract={opened}
          canDelete={can("contracts.delete")}
          onClose={() => setOpened(null)}
          onDeleted={() => {
            setOpened(null);
            refetch();
          }}
        />
      )}
      {creating && (
        <NewContractModal
          onClose={() => setCreating(false)}
          onCreated={(contract) => {
            setCreating(false);
            setOpened(contract);
            refetch();
          }}
        />
      )}
    </PageContainer>
  );
}

function ContractDrawer({ contract, canDelete, onClose, onDeleted }: { contract: StudentContract; canDelete: boolean; onClose: () => void; onDeleted: () => void }) {
  const toast = useToast();
  const [opening, setOpening] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [tab, setTab] = useState<"preview" | "details">("preview");
  const s = contract.student;

  const openAttachment = async () => {
    if (opening) return;
    setOpening(true);
    try {
      await contractsApi.openAttachment(contract.id);
    } catch (err) {
      toast.error("Could not open the score record", { description: getErrorMessage(err) });
    } finally {
      setOpening(false);
    }
  };

  return (
    <Drawer
      open
      size="lg"
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <span className="font-mono tabular-nums">{contract.reference}</span>
          {contract.is_special && <Badge tone="warning">Special case</Badge>}
        </span>
      }
      description={`Contract date ${formatDate(contract.contract_date)}${contract.created_by ? ` · made by ${contract.created_by}` : ""}`}
      footer={
        <>
          {canDelete && (
            <Button variant="outline" leftIcon={Trash2} className="text-danger" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          )}
          <ButtonLink href={contractPrintPath(contract.id)} target="_blank" rel="noopener" leftIcon={Printer}>
            Print / PDF
          </ButtonLink>
        </>
      }
    >
      <SegmentedTabs
        items={[
          { id: "preview" as const, label: "Preview" },
          { id: "details" as const, label: "Details" },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "preview" ? (
        <div className="mt-4">
          <ContractPreview contract={contract} />
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-5">
          <Section title="Student (as on the contract)">
            <StudentFacts student={s} />
          </Section>

          <Section title="Contract">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <Fact label="Academic year" value={contract.academic_year?.code || contract.academic_year?.name_en || "—"} />
              <Fact label="Year / Semester" value={`Year ${contract.year_level} · Semester ${contract.semester}`} />
              <Fact label="Phone" value={<span className="tabular-nums">{contract.phone}</span>} />
            </dl>
            <Quote label="ទទួលស្គាល់ថា · Acknowledges">{contract.acknowledgement}</Quote>
            <Quote label="សន្យា និងយល់ព្រម · Promises and agrees">{contract.promise}</Quote>
            {contract.attachment && (
              <button
                type="button"
                onClick={() => void openAttachment()}
                disabled={opening}
                className="mt-4 flex w-full items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-left transition-colors hover:bg-surface-hover disabled:opacity-60"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary-soft-fg">
                  <Paperclip size={16} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{contract.attachment.name}</span>
                  <span className="block text-xs text-fg-muted">{opening ? "Opening…" : `Score record · ${fileSize(contract.attachment.size)} · Open in a new tab`}</span>
                </span>
              </button>
            )}
          </Section>

          {contract.is_special && (
            <Section title="Why a second contract">
              <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm whitespace-pre-line text-warning-soft-fg">{contract.special_reason}</p>
            </Section>
          )}
        </div>
      )}

      <ConfirmationDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        tone="danger"
        title={`Delete ${contract.reference}?`}
        description="The contract and its score record are removed. The student can then get a new contract without a special case. This is kept in the student's Change log."
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        onConfirm={async () => {
          await contractsApi.remove(contract.id);
          toast.success("Contract deleted", { description: `${contract.reference} · ${s.name_en}` });
          onDeleted();
        }}
      />
    </Drawer>
  );
}

type FormErrors = Partial<
  Record<
    "student" | "academic_year_id" | "year_level" | "semester" | "phone" | "contract_date" | "acknowledgement" | "promise" | "special_reason" | "score_record" | "form",
    string
  >
>;

function NewContractModal({ onClose, onCreated }: { onClose: () => void; onCreated: (contract: StudentContract) => void }) {
  const toast = useToast();
  const [picked, setPicked] = useState<StudentBrief | null>(null);
  const lookups = useRequest((signal) => studentsApi.lookups(signal), "lookups");
  const details = useRequest((signal) => contractsApi.student(picked!.id, signal), picked?.id ?? 0, { enabled: !!picked });
  const student = picked && details.data?.id === picked.id ? details.data : null;

  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});

  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      dismissible={!pending}
      title="New contract"
      description="កិច្ចសន្យានិស្សិត · The student's details come from their record."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form="contract-form" loading={pending} loadingText="Saving…" disabled={!student}>
            Save &amp; preview
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <StudentPicker
          value={picked}
          onChange={(s) => {
            setPicked(s);
            setErrors({});
          }}
          error={errors.student}
          disabled={pending}
        />
        {picked && !student && (details.error ? <ErrorState compact error={details.error} onRetry={details.refetch} /> : <Skeleton className="h-40" />)}
        {student && (
          <ContractFields
            key={student.id}
            student={student}
            academicYears={lookups.data?.academic_years ?? []}
            pending={pending}
            errors={errors}
            onSubmit={async (form) => {
              setPending(true);
              setErrors({});
              try {
                const contract = await contractsApi.create(form);
                toast.success("Contract saved", { description: `${contract.reference} · ${student.name_en}` });
                onCreated(contract);
              } catch (err) {
                setErrors(
                  err instanceof ApiError && err.isValidation
                    ? {
                        student: err.fieldError("student_id"),
                        academic_year_id: err.fieldError("academic_year_id"),
                        year_level: err.fieldError("year_level"),
                        semester: err.fieldError("semester"),
                        phone: err.fieldError("phone"),
                        contract_date: err.fieldError("contract_date"),
                        acknowledgement: err.fieldError("acknowledgement"),
                        promise: err.fieldError("promise"),
                        special_reason: err.fieldError("special_reason"),
                        score_record: err.fieldError("score_record"),
                      }
                    : { form: getErrorMessage(err) },
                );
                setPending(false);
              }
            }}
          />
        )}
        {errors.form && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {errors.form}
          </p>
        )}
      </div>
    </Modal>
  );
}

function ContractFields({
  student,
  academicYears,
  pending,
  errors: serverErrors,
  onSubmit,
}: {
  student: ContractFormStudent;
  academicYears: { id: number; code: string | null; name_en: string; is_current: boolean }[];
  pending: boolean;
  errors: FormErrors;
  onSubmit: (form: Parameters<typeof contractsApi.create>[0]) => Promise<void>;
}) {
  const hasContract = student.contracts.length > 0;
  const currentYear = academicYears.find((y) => y.is_current) ?? academicYears[academicYears.length - 1];
  const [special, setSpecial] = useState(false);
  const [academicYear, setAcademicYear] = useState(currentYear ? String(currentYear.id) : "");
  const [yearLevel, setYearLevel] = useState(student.year_level ? String(Math.min(student.year_level, 5)) : "");
  const [semester, setSemester] = useState(student.semester ? String(student.semester) : "");
  const [phone, setPhone] = useState(student.phone ?? "");
  const [contractDate, setContractDate] = useState(todayIso());
  const [acknowledgement, setAcknowledgement] = useState("");
  const [promise, setPromise] = useState("");
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const shown = { ...serverErrors, ...Object.fromEntries(Object.entries(errors).filter(([, v]) => v)) };
  const locked = hasContract && !special;
  const busy = pending || preparing;

  const missing = [
    !student.name_kh && "Khmer name",
    !student.gender && "sex",
    !student.date_of_birth && "date of birth",
    !student.campus && "campus",
    !student.shift && "shift",
  ].filter(Boolean);

  const pickFile = async (picked: File | undefined) => {
    if (fileInput.current) fileInput.current.value = "";
    if (!picked) return;
    if (!FILE_TYPES.includes(picked.type) && !picked.type.startsWith("image/")) {
      setErrors((e) => ({ ...e, score_record: "Attach a PDF, JPG or PNG file." }));
      return;
    }
    // Photos are made smaller (and turned the right way up) before upload; a PDF is sent as it is.
    setPreparing(true);
    try {
      const ready = picked.type === "application/pdf" ? picked : await shrinkPhoto(picked);
      if (ready.size > MAX_FILE_BYTES) throw new Error("The file is larger than 5 MB. Choose a smaller one.");
      setFile(ready.name === picked.name ? ready : new File([ready], picked.name.replace(/\.[^.]+$/, "") + ".jpg", { type: ready.type }));
      setErrors((e) => ({ ...e, score_record: undefined }));
    } catch (err) {
      setErrors((e) => ({ ...e, score_record: err instanceof PhotoError || err instanceof Error ? err.message : "Could not read this file." }));
    } finally {
      setPreparing(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || locked) return;
    const next: FormErrors = {
      academic_year_id: academicYear ? undefined : "Choose the academic year.",
      year_level: yearLevel ? undefined : "Choose the year.",
      semester: semester ? undefined : "Choose the semester.",
      phone: /^[0-9+()\s-]{6,30}$/.test(phone.trim()) ? undefined : "Enter a phone number (digits only).",
      contract_date: contractDate ? undefined : "Choose the date.",
      acknowledgement: acknowledgement.trim() ? undefined : "Write what the student acknowledges.",
      promise: promise.trim() ? undefined : "Write what the student promises and agrees to.",
      special_reason: special && !reason.trim() ? "Write why this student needs a second contract." : undefined,
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    void onSubmit({
      student_id: student.id,
      academic_year_id: Number(academicYear),
      year_level: Number(yearLevel),
      semester: Number(semester),
      phone: phone.trim(),
      contract_date: contractDate,
      acknowledgement: acknowledgement.trim(),
      promise: promise.trim(),
      special_reason: special ? reason.trim() : "",
      score_record: file,
    });
  };

  return (
    <form id="contract-form" onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div className="rounded-xl border border-border bg-surface-muted/50 p-4">
        <p className="mb-3 text-xs font-medium tracking-wide text-fg-muted uppercase">From the student record</p>
        <StudentFacts student={student} />
        {missing.length > 0 && (
          <p className="mt-3 flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-soft-fg">
            <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            Missing on the student record: {missing.join(", ")}. The contract leaves a blank line to write by hand; correct the student record first if you can.
          </p>
        )}
      </div>

      {hasContract && (
        <div className={cn("rounded-xl border p-4", special ? "border-warning/50 bg-warning-soft/40" : "border-warning/50 bg-warning-soft")}>
          <p className="flex items-start gap-2 text-sm font-medium text-warning-soft-fg">
            <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            Student ID {student.student_code} already has a contract:{" "}
            {student.contracts.map((c, i) => (
              <span key={c.id}>
                {i > 0 && ", "}
                <Link href={contractPrintPath(c.id)} className="font-mono underline underline-offset-2">
                  {c.reference}
                </Link>{" "}
                ({formatDate(c.contract_date)})
              </span>
            ))}
          </p>
          {special ? (
            <div className="mt-3">
              <Textarea
                id="special-reason"
                label="Why a second contract (special case)"
                required
                rows={2}
                maxLength={1000}
                placeholder="e.g. Re-joined with batch 24; new terms agreed with the head of the academic office."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                error={shown.special_reason}
                disabled={busy}
              />
              <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={() => setSpecial(false)} disabled={busy}>
                Cancel special case
              </Button>
            </div>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p className="text-sm text-warning-soft-fg">One contract per student. Only make another one for a real special case.</p>
              <Button type="button" variant="outline" size="sm" leftIcon={Sparkles} onClick={() => setSpecial(true)}>
                Special case: make another
              </Button>
            </div>
          )}
        </div>
      )}

      <fieldset disabled={locked} className={cn("flex flex-col gap-4 transition-opacity", locked && "pointer-events-none opacity-50")}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Select
            label="Academic year"
            required
            options={academicYears.map((y) => ({ value: String(y.id), label: y.code || y.name_en }))}
            value={academicYear}
            onValueChange={setAcademicYear}
            error={shown.academic_year_id}
            disabled={busy || locked}
          />
          <Select label="Year" required options={YEAR_OPTIONS} value={yearLevel} onValueChange={setYearLevel} error={shown.year_level} disabled={busy || locked} />
          <Select label="Semester" required options={SEMESTER_OPTIONS} value={semester} onValueChange={setSemester} error={shown.semester} disabled={busy || locked} />
          <Input
            label="Phone"
            required
            inputMode="tel"
            maxLength={30}
            hint={student.phone && phone.replace(/\D/g, "") !== student.phone.replace(/\D/g, "") ? `On the record: ${student.phone}` : undefined}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            error={shown.phone}
            disabled={busy || locked}
          />
          <Input
            label="Contract date"
            type="date"
            required
            value={contractDate}
            onChange={(e) => setContractDate(e.target.value)}
            error={shown.contract_date}
            disabled={busy || locked}
          />
        </div>

        <Textarea
          id="contract-ack"
          label="ខ្ញុំបាទ /នាងខ្ញុំ ទទួលស្គាល់ថា · The student acknowledges"
          required
          rows={3}
          maxLength={3000}
          placeholder="សូមសរសេរព័ត៌មានលម្អិត… e.g. stopped studying in batch 21 because they failed the year."
          value={acknowledgement}
          onChange={(e) => setAcknowledgement(e.target.value)}
          error={shown.acknowledgement}
          disabled={busy || locked}
        />
        <Textarea
          id="contract-promise"
          label="ខ្ញុំបាទ /នាងខ្ញុំ សន្យា និងយល់ព្រម · The student promises and agrees"
          required
          rows={3}
          maxLength={3000}
          placeholder="សូមសរសេរការសន្យារបស់អ្នក… e.g. come back with batch 24, year 1 semester 2, in April 2027."
          value={promise}
          onChange={(e) => setPromise(e.target.value)}
          error={shown.promise}
          disabled={busy || locked}
        />

        <div>
          <p className="mb-1.5 text-sm font-medium">
            Score record <span className="font-normal text-fg-muted">· តារាងពិន្ទុ (optional)</span>
          </p>
          <input ref={fileInput} type="file" accept="application/pdf,image/*" className="sr-only" tabIndex={-1} onChange={(e) => void pickFile(e.target.files?.[0])} />
          {file ? (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-surface-muted/60 px-3 py-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary-soft-fg">
                <Paperclip size={16} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{file.name}</span>
                <span className="block text-xs text-fg-muted">{fileSize(file.size)}</span>
              </span>
              <Button type="button" variant="ghost" size="sm" leftIcon={X} onClick={() => setFile(null)} disabled={busy}>
                Remove
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={busy || locked}
              className={cn(
                "flex w-full flex-col items-center gap-1 rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60",
                shown.score_record ? "border-danger/60" : "border-border",
              )}
            >
              <Upload size={20} className="text-fg-muted" aria-hidden="true" />
              <span className="text-sm font-medium">{preparing ? "Preparing the file…" : "Choose a PDF, JPG or PNG"}</span>
              <span className="text-xs text-fg-muted">Photos are made smaller automatically · up to 5 MB</span>
            </button>
          )}
          {shown.score_record && <p className="mt-1 text-xs text-danger">{shown.score_record}</p>}
        </div>
      </fieldset>
    </form>
  );
}

function StudentFacts({ student: s }: { student: ContractStudent }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
      <Fact
        label="Name"
        value={
          <>
            {s.name_kh || "—"}
            <span className="block font-normal text-fg-muted">{s.name_en}</span>
          </>
        }
      />
      <Fact label="Student ID" value={<span className="font-mono tabular-nums">{s.student_code}</span>} />
      <Fact label="Sex · Date of birth" value={`${s.gender ? (GENDERS[s.gender] ?? s.gender) : "—"} · ${s.date_of_birth ? formatDate(s.date_of_birth) : "—"}`} />
      <Fact label="Major" value={s.major?.name_en ?? "—"} />
      <Fact label="Batch · Shift" value={`${s.batch?.code || s.batch?.name_en || "—"} · ${s.shift?.name_en ?? "—"}`} />
      <Fact label="Campus" value={s.campus ? `${s.campus.name_en}${s.campus.name_kh ? ` · ${s.campus.name_kh}` : ""}` : "—"} />
    </dl>
  );
}

function Quote({ label, children }: { label: string; children: string }) {
  return (
    <div className="mt-4">
      <p className="text-sm text-fg-muted">{label}</p>
      <p className="mt-1 rounded-lg bg-surface-muted px-3 py-2 text-sm leading-relaxed break-words whitespace-pre-line">{children}</p>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2.5 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="mt-0.5 font-medium">{value}</dd>
    </div>
  );
}
