import { api } from "@/lib/api";

export type LetterStatus = "in_progress" | "done" | "cancelled" | "reissue_pending" | "replaced";

export type LetterPerson = {
  name: string | null;
  sex: string | null;
  student_code: string | null;
  batch: string | null;
  major: string | null;
  major_kh: string | null;
  faculty: string | null;
  phone: string | null;
  name_kh: string | null;
  en_surname: string | null;
  en_given_name: string | null;
  kh_surname: string | null;
  kh_given_name: string | null;
  date_of_birth: string | null;
  place_of_birth_en: string | null;
  place_of_birth_kh: string | null;
  current_address_en: string | null;
  current_address_kh: string | null;
  academic_year: string | null;
  nationality: string | null;
  degree: string | null;
};

export type ReissueReason = "lost" | "damaged" | "mistake";

export type ReissueRequest = {
  id: number;
  reason: ReissueReason;
  reason_name: string;
  note: string | null;
  status: "pending" | "approved" | "rejected";
  requested_by_id: number;
  requested_by: string | null;
  requested_at: string | null;
  decided_by: string | null;
  decided_at: string | null;
  rejection_reason: string | null;
  new_letter: { id: number; reference: string } | null;
};

export type Letter = {
  id: number;
  year: number;
  number: number;
  /** "1713/26" */
  reference: string;
  letter_type: string | null;
  letter_type_name: { en: string; kh: string | null } | null;
  copy_of_type: string | null;
  copy_of_name: { en: string; kh: string | null } | null;
  /** Old letters (before certificate records) may only have a student. */
  student_id: number | null;
  certificate_record_id: number | null;
  /** The snapshot printed on the letter (never the certificate record's current values). */
  person: LetterPerson;
  recipient: string | null;
  subject: string | null;
  urgent: boolean;
  language: "english" | "khmer" | null;
  signer_position: string | null;
  signer_position_name: string | null;
  signer_name: string | null;
  signer_name_kh: string | null;
  /** Status Certification only: the year level it certifies. */
  status_year: number | null;
  campus_id: number | null;
  campus: { id: number; code: string | null; name_en: string } | null;
  note: string | null;
  status: LetterStatus;
  cancel_reason: string | null;
  cancelled_at: string | null;
  issue_date: string | null;
  printed_at: string | null;
  created_by: string | null;
  created_at: string | null;
  /** Reissue chain: the letter this one replaced / the one that replaced it. */
  replaces: { id: number; reference: string } | null;
  replaced_by: { id: number; reference: string } | null;
  pending_reissue: ReissueRequest | null;
  /** Foundation, Pro. Certificate-AA/BA, Original Certificate: one per certificate record, reissued only with approval. */
  is_one_time: boolean;
  /** Only on a single letter's detail. */
  reissue_requests?: ReissueRequest[];
};

/** Read-only preview of the one-time / copy rules for a certificate record and letter type (the real check runs when the number is taken). */
export type OneTimeCheck = {
  blocked: boolean;
  code?: string;
  message?: string;
  offer_copy?: boolean;
  existing?: { reference: string; issue_date: string | null; letter_type: string; status?: LetterStatus } | null;
};

export type Signer = { code: string; name_en: string; name_kh: string; person_en: string | null; person_kh: string | null };
export type Numbering = { year: number; last_number: number; next: string; next_number: number; signers: Signer[] };

export type LetterPage = {
  data: Letter[];
  current_page: number;
  last_page: number;
  total: number;
  numbering: Numbering;
  /** One-time letters with no certificate record (imported from the old sheet): they cannot count until linked. */
  unlinked_one_time: number;
};

export type LetterFilters = {
  search?: string;
  month?: string;
  letter_type?: string;
  /** The type's originals and its copies (the list tabs). */
  document?: string;
  status?: string;
  campus_id?: string;
  urgent?: string;
  certificate_record_id?: string;
  unlinked_one_time?: string;
};

export type LetterImportReport = {
  dry_run: boolean;
  fatal: string | null;
  total_rows: number;
  created: number;
  skipped: number;
  ignored_empty: number;
  records_matched: number;
  records_unmatched: number;
  created_types: string[];
  counters: Record<string, string>;
  problems: { row: number; message: string }[];
  warnings: { row: number; message: string }[];
};

/** score and grade_point are null for TR, W, IP... (and for transcripts frozen before these columns existed). */
export type TranscriptRow = { code: string | null; title: string; credits: number; grade: string | null; score?: number | null; grade_point?: number | null };

/** What the Official Transcript page prints. Header values are the letter's snapshot; rows are frozen after the first print. */
export type TranscriptData = {
  reference: string;
  status: LetterStatus;
  /** True once the rows were saved by the first print. */
  frozen: boolean;
  can_refresh: boolean;
  issue_date: string | null;
  signer_position: string | null;
  signer_position_name: string | null;
  /** Printed above the signature. Khmer is one line, or two ("ជ.សាកលវិទ្យាធិការ" then their own title) for anyone signing for the President. */
  signer_title: { en: string; kh: string[] };
  signer_name: string | null;
  header: {
    given_name: string | null;
    surname: string | null;
    date_of_birth: string | null;
    place_of_birth: string | null;
    address: string | null;
    student_code: string | null;
    sex: string | null;
    nationality: string | null;
    degree: string | null;
    major: string | null;
    academic_year: string | null;
  };
  /** Last semester that prints (semester number), 0 when none. */
  through: number;
  /** Academic year (1-4) => institution the student transferred in from. */
  transfers: Record<string, string>;
  /** Semester number (1-8) => rows. Semesters after `through` are not present. */
  semesters: Record<string, TranscriptRow[]>;
  total_credits: number;
  gpa: number | null;
};

/** The Khmer / English lines of the Status Certification. `**bold**` marks the words printed bold. */
export type StatusCertificationData = {
  reference: string;
  status: LetterStatus;
  frozen: boolean;
  can_refresh: boolean;
  signer_position_name: string | null;
  /** Printed above the signature. Khmer is one line, or two ("ជ.សាកលវិទ្យាធិការ" then their own title) for anyone signing for the President. */
  signer_title: { en: string; kh: string[] };
  signer_name: string | null;
  content: {
    year: number;
    semester: number;
    /** null when it cannot be found: staff type it before printing. */
    academic_year: string | null;
    degree_en: string | null;
    degree_kh: string | null;
    major_kh: string | null;
    lunar_date: string;
    issue_date: string;
    signer_name_kh: string | null;
  };
  person: {
    name_kh: string | null;
    name_en: string;
    sex_kh: string;
    sex_en: string;
    student_code: string | null;
    nationality: string | null;
    place_of_birth_kh: string | null;
    place_of_birth_en: string | null;
    current_address_kh: string | null;
    current_address_en: string | null;
    major_en: string | null;
  };
  lines: {
    number: string;
    kh_dob: string | null;
    en_dob: string | null;
    kh_paragraph: string;
    en_paragraph: string;
    lunar_date: string;
    kh_issue_date: string;
    en_issue_date: string;
  };
};

/** The Provisional Certificate (Pro. Certificate-AA / BA). Same shape of flow as the status certification. */
export type ProvisionalData = {
  reference: string;
  status: LetterStatus;
  frozen: boolean;
  can_refresh: boolean;
  signer_title: { en: string; kh: string[] };
  signer_name: string | null;
  content: {
    degree_en: string;
    degree_kh: string;
    /** null when it cannot be found: staff type it before printing. */
    major_kh: string | null;
    /** YYYY-MM-DD, null until typed (or set on the record). */
    exam_date: string | null;
    lunar_date: string;
    issue_date: string;
    signer_name_kh: string | null;
  };
  person: StatusCertificationData["person"];
  lines: {
    number: string;
    kh_dob: string | null;
    en_dob: string | null;
    kh_paragraph: string;
    en_paragraph: string;
    kh_exam: string | null;
    en_exam: string | null;
    lunar_date: string;
    kh_issue_date: string;
    en_issue_date: string;
  };
};

export type ProvisionalCorrections = Partial<Record<"lunar_date" | "major_kh" | "exam_date", string>>;

/** Values staff may correct on the page before printing. */
export type StatusCorrections = Partial<Record<"lunar_date" | "academic_year" | "major_kh", string>>;

export const lettersApi = {
  statusCertification: (id: number, corrections: StatusCorrections, signal?: AbortSignal) =>
    api.get<{ data: StatusCertificationData }>(`/letters/${id}/status-certification`, { query: corrections, signal }).then((r) => r.data),
  /** First call saves the content and the print date; later calls change nothing. */
  printStatusCertification: (id: number, corrections: StatusCorrections) =>
    api.post<{ data: StatusCertificationData }>(`/letters/${id}/status-certification/print`, corrections).then((r) => r.data),
  refreshStatusCertification: (id: number, corrections: StatusCorrections) =>
    api.post<{ data: StatusCertificationData }>(`/letters/${id}/status-certification/refresh`, corrections).then((r) => r.data),
  provisional: (id: number, corrections: ProvisionalCorrections, signal?: AbortSignal) =>
    api.get<{ data: ProvisionalData }>(`/letters/${id}/provisional`, { query: corrections, signal }).then((r) => r.data),
  /** Keeps the typed exam date on the certificate record, so it survives a page reload. */
  saveProvisionalExamDate: (id: number, examDate: string) => api.put(`/letters/${id}/provisional/exam-date`, { exam_date: examDate }),
  /** First call saves the content and the print date; later calls change nothing. */
  printProvisional: (id: number, corrections: ProvisionalCorrections) =>
    api.post<{ data: ProvisionalData }>(`/letters/${id}/provisional/print`, corrections).then((r) => r.data),
  refreshProvisional: (id: number, corrections: ProvisionalCorrections) =>
    api.post<{ data: ProvisionalData }>(`/letters/${id}/provisional/refresh`, corrections).then((r) => r.data),
  transcript: (id: number, signal?: AbortSignal) => api.get<{ data: TranscriptData }>(`/letters/${id}/transcript`, { signal }).then((r) => r.data),
  /** First call saves the printed rows and the print date; later calls change nothing. */
  printTranscript: (id: number) => api.post<{ data: TranscriptData }>(`/letters/${id}/transcript/print`, {}).then((r) => r.data),
  refreshTranscript: (id: number) => api.post<{ data: TranscriptData }>(`/letters/${id}/transcript/refresh`, {}).then((r) => r.data),
  list: (query: LetterFilters & { page?: number }, signal?: AbortSignal) => api.get<LetterPage>("/letters", { query, signal }),
  create: (input: Record<string, unknown>) => api.post<{ data: Letter }>("/letters", input).then((r) => r.data),
  update: (id: number, input: Record<string, unknown>) => api.put<{ data: Letter }>(`/letters/${id}`, input).then((r) => r.data),
  get: (id: number) => api.get<{ data: Letter }>(`/letters/${id}`).then((r) => r.data),
  requestReissue: (id: number, reason: ReissueReason, note: string) => api.post<{ data: Letter }>(`/letters/${id}/reissue`, { reason, note: note || null }).then((r) => r.data),
  approveReissue: (requestId: number) => api.post<{ data: Letter }>(`/letters/reissue-requests/${requestId}/approve`, {}).then((r) => r.data),
  rejectReissue: (requestId: number, reason: string) => api.post<{ data: Letter }>(`/letters/reissue-requests/${requestId}/reject`, { reason }).then((r) => r.data),
  setStatus: (id: number, status: "in_progress" | "done") => api.put<{ data: Letter }>(`/letters/${id}/status`, { status }).then((r) => r.data),
  /** Link an old letter to the certificate record staff picked (never by name matching). */
  linkRecord: (id: number, certificateRecordId: number) => api.put<{ data: Letter }>(`/letters/${id}/certificate-record`, { certificate_record_id: certificateRecordId }).then((r) => r.data),
  cancel: (id: number, reason: string) => api.post<{ data: Letter }>(`/letters/${id}/cancel`, { reason }).then((r) => r.data),
  oneTimeCheck: (query: { certificate_record_id: number; letter_type: string; copy_of_type?: string }, signal?: AbortSignal) =>
    api.get<{ data: OneTimeCheck }>("/letters/one-time-check", { query, signal }).then((r) => r.data),
  numbering: (signal?: AbortSignal) => api.get<{ data: Numbering }>("/letters/numbering", { signal }).then((r) => r.data),
  setStart: (year: number, start: number) => api.put<{ data: Numbering }>("/letters/numbering", { year, start }).then((r) => r.data),
  import: (file: File, dryRun: boolean, createMissingTypes: boolean) => {
    const body = new FormData();
    body.append("file", file);
    body.append("dry_run", dryRun ? "1" : "0");
    body.append("create_missing_types", createMissingTypes ? "1" : "0");
    return api.post<LetterImportReport>("/letters/import", body, { timeoutMs: 5 * 60_000 });
  },
};
