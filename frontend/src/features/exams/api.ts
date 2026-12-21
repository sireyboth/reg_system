import { publicLangHeaders } from "@/components/public/public-language";
import { api } from "@/lib/api";

// ---- Exam Setup: lecturers, subjects, rooms ---------------------------------------------------

export type Lecturer = {
  id: number;
  code: string;
  name_en: string;
  name_kh: string | null;
  phone: string | null;
  is_active: boolean;
  sort_order: number;
};

export type ExamSubject = {
  id: number;
  code: string | null;
  name_en: string;
  name_kh: string | null;
  is_active: boolean;
  sort_order: number;
};

export type ExamRoom = {
  id: number;
  /** Rooms are only offered to exam periods of this campus. Null for old rooms not yet given one. */
  campus_id: number | null;
  campus: { id: number; name_en: string; name_kh: string | null } | null;
  code: string;
  building: string | null;
  capacity: number;
  is_active: boolean;
  sort_order: number;
};

export type ExamSetupType = "lecturers" | "subjects" | "rooms";

export type ExamSetupItem = Lecturer | ExamSubject | ExamRoom;

export type LecturerImportReport = {
  dry_run: boolean;
  fatal: string | null;
  total_rows: number;
  created: number;
  updated: number;
  skipped: number;
  problems: { row: number; message: string }[];
};

// ---- Exam periods -------------------------------------------------------------------------------

export type ExamPeriodStatus = "draft" | "locked" | "closed";

export type ExamPeriodSummary = {
  id: number;
  /** Random code in this period's own student link: /exam-schedule/{public_code}. */
  public_code: string;
  /** Null only for periods made before campuses existed. */
  campus_id: number | null;
  campus: { id: number; name_en: string; name_kh: string | null } | null;
  title: string;
  term_title: string | null;
  start_date: string;
  end_date: string;
  status: ExamPeriodStatus;
  locked_at: string | null;
  note: string | null;
  /** Score hand-in deadline printed on the exam packet labels. */
  score_due_text: string | null;
  candidates_count: number;
  registrations_count: number;
  paid_count: number;
  assignments_count: number;
  created_at: string | null;
};

export type ExamTimeSlot = { id: number; start_time: string; end_time: string; in_use: boolean };
export type ExamDay = { id: number; date: string; lunar_date_text: string | null; in_use: boolean };

export type ExamPeriodDetail = ExamPeriodSummary & {
  subjects_count: number;
  /** Students with at least one paid subject; each student counts once. */
  paid_students_count: number;
  /** Rooms (room + subject + time) in the schedule. */
  sections_count: number;
  /** Rooms whose attendance was saved; equals sections_count once Finalize has run. */
  attendance_saved_count: number;
  /** Rooms whose scores were saved at least once (step 07). */
  scores_saved_count: number;
  /** Lecturer payment (step 08): price per paper in US dollars; null = not set yet. */
  lecturer_pay_price: number | null;
  time_slots: ExamTimeSlot[];
  days: ExamDay[];
  default_time_slots: { start_time: string; end_time: string }[];
  /** The four signature blocks under the score list, left to right (blank block = not printed). */
  score_signers: RosterSigner[];
  /** The four signature blocks under the payment list Excel, left to right (blank block = not printed). */
  payment_signers: RosterSigner[];
};

export type ExamPeriodInput = {
  campus_id: number;
  title: string;
  term_title: string | null;
  start_date: string;
  end_date: string;
  note: string | null;
};

// ---- Import -----------------------------------------------------------------------------------------

export type ImportUnknownName = {
  key: string;
  kind: "lecturer" | "subject";
  text: string;
  rows: number;
  suggestion: { id: number; name: string } | null;
  /** Set when the suggested choice is "same as" another new name in this file. */
  same_as: string | null;
  /** An existing record's id, "new", or "as:<key>" (same as another new name in the file). */
  choice: number | string;
};

export type ImportProblem = {
  row: number;
  kind: "error" | "skip" | "warning";
  message: string;
  student_code: string | null;
  full_name: string | null;
  phone: string | null;
  major: string | null;
  subject: string | null;
  lecturer: string | null;
  batch: string | null;
};

export type ExamImportReport = {
  dry_run: boolean;
  fatal: string | null;
  file_name: string;
  total_rows: number;
  ready: number;
  already_imported: number;
  errors: number;
  students: number;
  new_students: number;
  new_subjects: number;
  new_lecturers: number;
  unknown: ImportUnknownName[];
  problems: ImportProblem[];
  details_limit: number;
};

// ---- Payment ------------------------------------------------------------------------------------------

export type CandidateSubject = {
  registration_id: number;
  subject: string;
  lecturer: string | null;
  is_paid: boolean;
  paid_marked_at: string | null;
  scheduled: boolean;
};

export type Candidate = {
  id: number;
  student_code: string;
  full_name: string;
  phone: string | null;
  major: string | null;
  batch: string | null;
  total: number;
  paid: number;
  subjects: CandidateSubject[];
};

/** A student's own details, as corrected by hand. Blank optional fields are saved as empty. */
export type CandidateDetails = Pick<Candidate, "student_code" | "full_name" | "phone" | "major" | "batch">;

/** One student x subject added by hand. Name and details are only used when the Student ID is new to the period. */
export type NewRegistration = {
  student_code: string;
  full_name?: string;
  phone?: string;
  major?: string;
  batch?: string;
  subject_id: number;
  lecturer_id?: number | null;
};

export type CandidatePage = {
  data: Candidate[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
  batches: string[];
  totals: { students: number; registrations: number; paid: number };
};

// ---- Schedule -----------------------------------------------------------------------------------------

export type CheckItem = { type: string; message: string; section_id?: number; assignment_id?: number };
export type CheckResult = { problems: CheckItem[]; warnings: CheckItem[] };

export type WaitingGroup = { subject_id: number; subject: string; lecturer_id: number | null; lecturer: string | null; count: number };

export type Board = {
  status: ExamPeriodStatus;
  day_id: number | null;
  days: { id: number; date: string }[];
  slots: { id: number; label: string }[];
  rooms: { id: number; code: string; building: string | null; capacity: number; is_active: boolean }[];
  cells: {
    slot_id: number;
    room_id: number;
    used: number;
    sections: { id: number; subject: string; lecturer: string | null; count: number }[];
  }[];
  waiting: WaitingGroup[];
  check: CheckResult;
};

export type PlaceResult = { placed: number; skipped: { registration_id: number; student_code: string; full_name: string; reason: string }[] };

export type AutoScheduleResult = {
  placed: number;
  left: number;
  skipped: { subject: string; lecturer: string | null; count: number; reason: string }[];
};

export type LateAddition = {
  registration_id: number;
  student_code: string;
  full_name: string;
  subject: string;
  lecturer: string | null;
  ok: boolean;
  reason: string | null;
  place: { date: string; time: string; room: string; seat: number } | null;
};

export type ScheduleRow = {
  assignment_id: number;
  section_id: number;
  candidate_id: number;
  student_code: string;
  full_name: string;
  /** "M" / "F" from the student record with the same ID; null when there is none. */
  gender: string | null;
  phone: string | null;
  major: string | null;
  batch: string | null;
  subject_id: number;
  subject: string;
  lecturer_id: number | null;
  lecturer: string | null;
  lecturer_code: string | null;
  day_id: number;
  date: string;
  time: string;
  start_time: string;
  room_id: number;
  room: string;
  seat: number;
  attendance: Attendance;
  added_after_lock: boolean;
};

export type RowFilters = {
  day_id?: string;
  time_slot_id?: string;
  room_id?: string;
  subject_id?: string;
  lecturer_id?: string;
  batch?: string;
  candidate_id?: string;
  section_id?: string;
  search?: string;
};

// ---- Attendance and roster ---------------------------------------------------------------------------------

export type Attendance = "present" | "reject" | "delay";

export type SectionInfo = {
  id: number;
  day_id: number;
  date: string;
  time_slot_id: number;
  time: string;
  start_time: string;
  room_id: number;
  room: string;
  subject_id: number;
  subject: string;
  lecturer_id: number | null;
  lecturer: string | null;
  lecturer_kh: string | null;
  lecturer_code: string | null;
};

export type SectionSummary = SectionInfo & {
  students: number;
  sheets: number | null;
  attendance_saved_at: string | null;
  /** Paid students who were not absent (Reject): the ones who can get a score. */
  scorable: number;
  scored: number;
  scores_saved_at: string | null;
};

/** Score entry for one room. can_score is false for an absent (Reject) student; the server refuses their score too. */
export type SectionScores = {
  section: SectionInfo;
  attendance_saved_at: string | null;
  saved_at: string | null;
  max_score: number;
  students: { assignment_id: number; seat: number; student_code: string; full_name: string; batch: string | null; attendance: Attendance; can_score: boolean; score: number | null }[];
};

export type SectionAttendance = {
  section: SectionInfo;
  saved_at: string | null;
  students: { assignment_id: number; seat: number; student_code: string; full_name: string; batch: string | null; attendance: Attendance; added_after_lock: boolean }[];
};

export type RosterDay = {
  day_id: number;
  date: string;
  lunar_text: string;
  lunar_text_calculated: string;
  lunar_text_overridden: boolean;
  solar_text: string;
  rows: { no: number; section_id: number; subject: string; lecturer: string | null; lecturer_code: string | null; room: string; time: string; students: number; sheets: number | null }[];
};

/**
 * Attendance overview for the Roster screen (not printed). Counts are per exam (student x subject) of paid
 * subjects; *_students are distinct people. Marks count only once a room's attendance is saved.
 */
export type AttendanceSummary = {
  total: number;
  total_students: number;
  present: number;
  delay: number;
  absent: number;
  absent_students: number;
  not_recorded: number;
  /** The same counts per subject, A-Z. */
  by_subject: { subject: string; total: number; present: number; delay: number; absent: number; not_recorded: number }[];
  absent_list: {
    assignment_id: number;
    student_code: string;
    full_name: string;
    phone: string | null;
    major: string | null;
    batch: string | null;
    subject: string;
    lecturer: string | null;
    date: string;
    time: string;
    room: string;
    seat: number;
  }[];
};

/** One signature block under the roster: left (approves), middle (receives), right (prepares). */
export type RosterSigner = { heading: string; position: string; name: string };

export type Roster = { title: string; term_title: string | null; signers: RosterSigner[]; days: RosterDay[] };

// ---- Lecturer payment (step 08) ----------------------------------------------------------------------------

/**
 * One subject + lecturer on one exam day. papers = paid students marked Present or Delay; null while a room of
 * this row has no saved attendance. price = custom_price ?? the period's price. total = papers x price, or null.
 */
export type LecturerPayRow = {
  no: number;
  subject_id: number;
  subject: string;
  lecturer_id: number;
  lecturer: string;
  lecturer_code: string | null;
  rooms: number;
  pending_rooms: number;
  papers: number | null;
  price: number | null;
  custom_price: number | null;
  note: string | null;
  total: number | null;
};

export type LecturerPayDay = {
  day_id: number;
  date: string;
  lunar_text: string;
  solar_text: string;
  rows: LecturerPayRow[];
  papers: number;
  amount: number;
  incomplete_rows: number;
  no_lecturer_rooms: number;
};

export type LecturerPay = {
  title: string;
  term_title: string | null;
  currency: "USD";
  default_price: number | null;
  signers: RosterSigner[];
  days: LecturerPayDay[];
  papers: number;
  amount: number;
};

const p = (id: number) => `/exam-periods/${id}`;

export const examsApi = {
  setupList: <T extends ExamSetupItem>(type: ExamSetupType, signal?: AbortSignal) =>
    api.get<{ data: T[] }>(`/exam-setup/${type}`, { signal }).then((r) => r.data),
  setupSave: (type: ExamSetupType, input: Record<string, unknown>, id?: number) =>
    id ? api.put(`/exam-setup/${type}/${id}`, input) : api.post(`/exam-setup/${type}`, input),
  setupDelete: (type: ExamSetupType, id: number) => api.delete(`/exam-setup/${type}/${id}`),

  importLecturers: (file: File, dryRun: boolean) => {
    const body = new FormData();
    body.append("file", file);
    body.append("dry_run", dryRun ? "1" : "0");
    return api.post<LecturerImportReport>("/exam-setup/lecturers/import", body, { timeoutMs: 5 * 60_000 });
  },

  periods: (signal?: AbortSignal) => api.get<{ data: ExamPeriodSummary[] }>("/exam-periods", { signal }).then((r) => r.data),
  period: (id: number, signal?: AbortSignal) => api.get<{ data: ExamPeriodDetail }>(`/exam-periods/${id}`, { signal }).then((r) => r.data),
  createPeriod: (input: ExamPeriodInput) => api.post<{ data: ExamPeriodDetail }>("/exam-periods", input).then((r) => r.data),
  /** removeScheduled: also drop days outside the new range that already have exams (unschedules them). */
  updatePeriod: (id: number, input: ExamPeriodInput, removeScheduled = false) =>
    api.put<{ data: ExamPeriodDetail }>(`/exam-periods/${id}`, removeScheduled ? { ...input, remove_scheduled: true } : input).then((r) => r.data),
  deletePeriod: (id: number) => api.delete(`/exam-periods/${id}`),
  saveTimeSlots: (id: number, slots: { id?: number; start_time: string; end_time: string }[]) =>
    api.put<{ data: ExamPeriodDetail }>(`/exam-periods/${id}/time-slots`, { slots }).then((r) => r.data),
  saveDays: (id: number, dates: string[]) => api.put<{ data: ExamPeriodDetail }>(`/exam-periods/${id}/days`, { dates }).then((r) => r.data),

  importFile: (id: number, file: File, dryRun: boolean, mappings: Record<string, number | string>) => {
    const body = new FormData();
    body.append("file", file);
    body.append("dry_run", dryRun ? "1" : "0");
    body.append("mappings", JSON.stringify(mappings));
    return api.post<ExamImportReport>(`${p(id)}/import`, body, { timeoutMs: 10 * 60_000 });
  },

  candidates: (id: number, query: { search?: string; batch?: string; payment?: string; page?: number }, signal?: AbortSignal) =>
    api.get<CandidatePage>(`${p(id)}/candidates`, { query, signal }),
  setPayment: (id: number, registrationId: number, isPaid: boolean) =>
    api.put<{ data: Candidate }>(`${p(id)}/registrations/${registrationId}/payment`, { is_paid: isPaid }).then((r) => r.data),
  payAll: (id: number, candidateId: number) => api.post<{ data: Candidate }>(`${p(id)}/candidates/${candidateId}/pay-all`).then((r) => r.data),
  addRegistration: (id: number, input: NewRegistration) => api.post<{ data: Candidate }>(`${p(id)}/registrations`, input).then((r) => r.data),
  deleteRegistration: (id: number, registrationId: number) => api.delete(`${p(id)}/registrations/${registrationId}`),
  updateCandidate: (id: number, candidateId: number, input: CandidateDetails) =>
    api.put<{ data: Candidate }>(`${p(id)}/candidates/${candidateId}`, input).then((r) => r.data),
  /** Removes the student and all their subjects; refused while any subject has a seat. */
  deleteCandidate: (id: number, candidateId: number) => api.delete(`${p(id)}/candidates/${candidateId}`),

  board: (id: number, dayId: number | null, signal?: AbortSignal) =>
    api.get<{ data: Board }>(`${p(id)}/board`, { query: { day_id: dayId ?? undefined }, signal }).then((r) => r.data),
  place: (id: number, input: { subject_id: number; lecturer_id: number | null; day_id: number; time_slot_id: number; room_ids: number[] }) =>
    api.post<PlaceResult>(`${p(id)}/place`, input),
  autoSchedule: (id: number) => api.post<AutoScheduleResult>(`${p(id)}/auto-schedule`),
  removeSection: (id: number, sectionId: number) => api.delete(`${p(id)}/sections/${sectionId}`),
  unassign: (id: number, assignmentId: number) => api.delete(`${p(id)}/assignments/${assignmentId}`),
  lock: (id: number) => api.post(`${p(id)}/lock`),
  unlock: (id: number) => api.post(`${p(id)}/unlock`),
  lateAdditions: (id: number, signal?: AbortSignal) => api.get<{ data: LateAddition[] }>(`${p(id)}/late-additions`, { signal }).then((r) => r.data),
  addLate: (id: number, registrationIds: number[]) => api.post<PlaceResult>(`${p(id)}/late-additions`, { registration_ids: registrationIds }),

  rows: (id: number, filters: RowFilters, signal?: AbortSignal) =>
    api.get<{ data: ScheduleRow[] }>(`${p(id)}/rows`, { query: filters, signal }).then((r) => r.data),

  sections: (id: number, dayId: number | null, signal?: AbortSignal) =>
    api.get<{ data: SectionSummary[] }>(`${p(id)}/sections`, { query: { day_id: dayId ?? undefined }, signal }).then((r) => r.data),
  attendance: (id: number, sectionId: number, signal?: AbortSignal) =>
    api.get<{ data: SectionAttendance }>(`${p(id)}/sections/${sectionId}/attendance`, { signal }).then((r) => r.data),
  saveAttendance: (id: number, sectionId: number, attendance: Record<number, Attendance>) =>
    api.put<{ data: SectionAttendance }>(`${p(id)}/sections/${sectionId}/attendance`, { attendance }).then((r) => r.data),

  scores: (id: number, sectionId: number, signal?: AbortSignal) =>
    api.get<{ data: SectionScores }>(`${p(id)}/sections/${sectionId}/scores`, { signal }).then((r) => r.data),
  saveScores: (id: number, sectionId: number, scores: Record<number, number | null>) =>
    api.put<{ data: SectionScores }>(`${p(id)}/sections/${sectionId}/scores`, { scores }).then((r) => r.data),

  finalizeAttendance: (id: number, dayId: number | null) =>
    api.post<{ data: { finalized: number } }>(`${p(id)}/sections/finalize-attendance`, { day_id: dayId ?? undefined }).then((r) => r.data),

  roster: (id: number, dayId: number | null, signal?: AbortSignal) =>
    api.get<{ data: Roster }>(`${p(id)}/roster`, { query: { day_id: dayId ?? undefined }, signal }).then((r) => r.data),
  saveLunarDate: (id: number, dayId: number, text: string | null) =>
    api.put<{ data: Roster }>(`${p(id)}/days/${dayId}/lunar-date`, { lunar_date_text: text }).then((r) => r.data),
  saveScoreDue: (id: number, text: string | null) =>
    api.put<{ data: { score_due_text: string | null } }>(`${p(id)}/score-due`, { score_due_text: text }).then((r) => r.data),
  saveScoreSigners: (id: number, signers: RosterSigner[]) =>
    api.put<{ data: RosterSigner[] }>(`${p(id)}/score-signers`, { signers }).then((r) => r.data),
  savePaymentSigners: (id: number, signers: RosterSigner[]) =>
    api.put<{ data: RosterSigner[] }>(`${p(id)}/payment-signers`, { signers }).then((r) => r.data),
  attendanceSummary: (id: number, dayId: number | null, signal?: AbortSignal) =>
    api.get<{ data: AttendanceSummary }>(`${p(id)}/attendance-summary`, { query: { day_id: dayId ?? undefined }, signal }).then((r) => r.data),
  lecturerPay: (id: number, dayId: number | null, signal?: AbortSignal) =>
    api.get<{ data: LecturerPay }>(`${p(id)}/lecturer-pay`, { query: { day_id: dayId ?? undefined }, signal }).then((r) => r.data),
  saveLecturerPayPrice: (id: number, price: number | null) =>
    api.put<{ data: LecturerPay }>(`${p(id)}/lecturer-pay/price`, { price }).then((r) => r.data),
  /** price null = use the period's price; price and note both null removes the override. */
  saveLecturerPayRate: (id: number, input: { subject_id: number; lecturer_id: number; price: number | null; note: string | null }) =>
    api.put<{ data: LecturerPay }>(`${p(id)}/lecturer-pay/rate`, input).then((r) => r.data),
  saveLecturerPaySigners: (id: number, signers: RosterSigner[]) =>
    api.put<{ data: RosterSigner[] }>(`${p(id)}/lecturer-pay/signers`, { signers }).then((r) => r.data),
  saveRosterSigners: (id: number, signers: RosterSigner[]) =>
    api.put<{ data: RosterSigner[] }>(`${p(id)}/roster-signers`, { signers }).then((r) => r.data),
};

/** API paths for file downloads (used with downloadFile). */
export const examDownloads = {
  schedule: (id: number) => `${p(id)}/export/schedule`,
  roster: (id: number) => `${p(id)}/export/roster`,
  attendance: (id: number) => `${p(id)}/export/attendance`,
  room: (id: number) => `${p(id)}/export/room`,
  score: (id: number) => `${p(id)}/export/score`,
  students: (id: number) => `${p(id)}/export/students`,
  attendanceResults: (id: number) => `${p(id)}/export/attendance-results`,
  scoreResults: (id: number) => `${p(id)}/export/score-results`,
  lecturerPay: (id: number) => `${p(id)}/export/lecturer-pay`,
  /** Summary sheet + Absent students sheet; not part of the roster. */
  attendanceSummary: (id: number) => `${p(id)}/export/attendance-summary`,
};

// ---- Public "find my exam" page (no login) ---------------------------------------------------

/** One scheduled subject of a student (backend StudentExamSchedule). */
export type StudentExam = {
  subject: { name_en: string | null; name_kh: string | null };
  /** YYYY-MM-DD */
  date: string;
  /** "08:00" */
  start_time: string;
  end_time: string;
  room: string;
  building: string | null;
  /** Seat / table number in the room. */
  seat_no: number;
};

export type StudentExamPeriod = {
  id: number;
  title: string;
  term_title: string | null;
  campus: string | null;
  start_date: string;
  end_date: string;
  exams: StudentExam[];
  /** unpaid: must pay first; pending: paid but not given a seat yet. */
  unscheduled: { subject: StudentExam["subject"]; reason: "unpaid" | "pending" }[];
};

export type StudentExamSchedule = {
  student_code: string;
  full_name: string;
  major: string | null;
  batch: string | null;
  periods: StudentExamPeriod[];
};

/** One student found by name on the public page. The full ID is never sent: only the masked one. */
export type PublicNameMatch = {
  key: string;
  masked_code: string;
  full_name: string;
  major: string | null;
  batch: string | null;
};

/** Header of a per-term link: which exam it is and whether students can see it yet. */
export type PublicExamPeriod = {
  title: string;
  term_title: string | null;
  campus: string | null;
  start_date: string;
  end_date: string;
  published: boolean;
};

export const publicExamApi = {
  /** `period` = the public code of a per-term link; omit it to search every recent published period. */
  lookup: (student_code: string, period?: string) =>
    api
      .post<{ data: StudentExamSchedule }>("/public/exam-schedule/lookup", { student_code, period }, { skipAuthRedirect: true, headers: publicLangHeaders() })
      .then((r) => r.data),

  /** Students whose name matches; each has a masked ID and a short-lived `key` to open their timetable. */
  searchName: (name: string, period?: string) =>
    api
      .post<{ data: PublicNameMatch[] }>("/public/exam-schedule/search-name", { name, period }, { skipAuthRedirect: true, headers: publicLangHeaders() })
      .then((r) => r.data),

  /** Timetable of a name-search match. Its student_code comes back masked ("••••909"). */
  lookupByKey: (key: string, period?: string) =>
    api
      .post<{ data: StudentExamSchedule }>("/public/exam-schedule/lookup", { key, period }, { skipAuthRedirect: true, headers: publicLangHeaders() })
      .then((r) => r.data),

  period: (code: string, signal?: AbortSignal) =>
    api
      .get<{ data: PublicExamPeriod }>(`/public/exam-schedule/periods/${encodeURIComponent(code)}`, { signal, skipAuthRedirect: true, headers: publicLangHeaders() })
      .then((r) => r.data),
};

/** General public page (every recent published period). */
export const PUBLIC_EXAM_SCHEDULE_PATH = "/exam-schedule";

/** One period's own student link; share it with SharePublicLink. */
export const publicExamSchedulePath = (publicCode: string) => `${PUBLIC_EXAM_SCHEDULE_PATH}/${publicCode}`;
