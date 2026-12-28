import { api } from "@/lib/api";
import type { GradeBand } from "./score-helpers";

/** Everything a certificate needs, typed by hand from the school system. Not linked to the student list. */
export type CertificateRecord = {
  id: number;
  student_code: string | null;
  en_surname: string | null;
  en_given_name: string | null;
  kh_surname: string | null;
  kh_given_name: string | null;
  gender: "M" | "F" | null;
  date_of_birth: string | null;
  nationality: string | null;
  /** A province from Academic Setup, or null (then the "Other" texts apply). */
  place_of_birth_province_id: number | null;
  place_of_birth_other_en: string | null;
  place_of_birth_other_kh: string | null;
  current_address_province_id: number | null;
  current_address_other_en: string | null;
  current_address_other_kh: string | null;
  /** The printed text (server's display rule); null while not set. */
  place_of_birth_en: string | null;
  place_of_birth_kh: string | null;
  current_address_en: string | null;
  current_address_kh: string | null;
  /** The old typed text of a record not yet moved to a province: shown as "Was: …". */
  place_of_birth_was: string | null;
  current_address_was: string | null;
  batch: string | null;
  major: string | null;
  degree: string | null;
  academic_year: string | null;
  /** Date of the comprehensive exam (YYYY-MM-DD), printed on the Provisional Certificate. */
  exam_date: string | null;
  note: string | null;
  /** "associate" / "bachelor", or null when the degree is empty or not one of them. */
  degree_kind: DegreeKind | null;
  degree_label: string | null;
  /** Required detail keys still empty (a degree that is not Associate/Bachelor counts as empty). */
  missing: string[];
  in_register_in: boolean;
  in_register_out: boolean;
  created_at: string | null;
  updated_at: string | null;
  /** One entry per one-time letter type (Foundation, Pro. Certificate-AA/BA, Original), issued or not (OneTimeDocuments). */
  issued_one_time: IssuedOneTime[];
};

/** A letter of a one-time document as listed on a record: In progress, Done, Reissue pending or Replaced. */
export type OneTimeLetter = { id: number; reference: string; status: string; issue_date: string | null; replaces: string | null };

export type IssuedOneTime = {
  type: string;
  name: string;
  /** Badge label, e.g. "FND". */
  short: string;
  issued: boolean;
  /** The one that counts now (after a reissue, the replacement). */
  letter: OneTimeLetter | null;
  /** Every issued letter of the type, oldest first: old -> new after a reissue. */
  chain: OneTimeLetter[];
};

export type DegreeKind = "associate" | "bachelor";

/** One subject line of a semester: always the LATEST attempt, with older attempts as history. */
export type ScoreRow = {
  id?: number;
  retake_of_id?: number | null;
  code: string | null;
  title: string;
  credits: number | null;
  score: number | null;
  special_code: string | null;
  letter?: string | null;
  grade_point?: number | null;
  is_special: boolean;
  history?: { id: number; credits: number; score: number | null; special_code: string | null; letter: string | null }[];
};

export type Totals = { gpa: number | null; credits_completed: number; credits_graded: number; rows: number };

export type PrintDocument = {
  key: string;
  name: string;
  allowed: boolean;
  reasons: string[];
  detail: string | null;
  years?: { year: number; allowed: boolean; reasons: string[]; through: number | null; through_label: string | null }[];
};

/** Everything calculated on the server (CertificateEligibility / CertificateScores). Never computed in the browser. */
export type Calc = {
  paid_through: number;
  scored_through: number;
  missing: Record<string, string>;
  documents: PrintDocument[];
  semesters: (Totals & { semester_no: number; label: string })[];
  cumulative: Totals;
  /** Only on a preview: letter and grade point of each row, by semester number and row index. */
  letters: Record<string, Record<string, { letter: string | null; grade_point: number | null }>> | null;
};

export type RecordLetter = { id: number; reference: string; letter_type: string | null; copy_of_type: string | null; status: string; issue_date: string | null };

export type CertificateDetail = CertificateRecord & {
  paid_semesters: number[];
  /** Institution per transferred academic year (1-4), e.g. {"1": "Asia HRDI"}. */
  transferred_from: Record<string, string>;
  semesters: Record<string, ScoreRow[]>;
  calc: Calc;
  /** The Khmer name of the major as a Status Certification will print it (null = not in Academic Setup). */
  status_hints: { major_kh: string | null };
  letters: RecordLetter[];
  letter_types: Record<string, string>;
};

export type CertificatePage = {
  data: CertificateRecord[];
  current_page: number;
  last_page: number;
  total: number;
};

/** The backend grade scale and pass mark, used only to show the letter while a score is typed. */
export type GradeScaleData = { scale: GradeBand[]; pass_score: number };

export type SetupSubject = { code: string | null; title: string; credits: number; is_special: boolean };

/** Where "Load" takes subjects from: Academic Setup > Subjects, or > Foundation courses (Year I). */
export type SetupSource = "subjects" | "foundation";

/** A saved course offered while typing. credits is a decimal string such as "3.0". */
export type CourseSuggestion = { id: number; code: string; title: string; credits: string | number };

/** Courses touched by a save: codes added to Courses, and titles that were typed but not saved because the code already exists. */
export type CourseNotice = { code: string; saved_title: string; pasted_title: string };
export type SaveResponse = { data: CertificateDetail; courses: { created: string[]; notices: CourseNotice[] } };

export const certificatesApi = {
  list: (query: { search?: string; degree?: string; one_time?: string; page?: number }, signal?: AbortSignal) => api.get<CertificatePage>("/certificate-records", { query, signal }),
  get: (id: number, signal?: AbortSignal) => api.get<{ data: CertificateDetail }>(`/certificate-records/${id}`, { signal }).then((r) => r.data),
  create: (input: Record<string, unknown>) => api.post<SaveResponse>("/certificate-records", input),
  update: (id: number, input: Record<string, unknown>) => api.put<SaveResponse>(`/certificate-records/${id}`, input),
  /** Course suggestions for the Code / Course title inputs: at most 10. */
  searchCourses: (q: string, signal?: AbortSignal) => api.get<{ data: CourseSuggestion[] }>("/courses/search", { query: { q }, signal }).then((r) => r.data),
  remove: (id: number) => api.delete<void>(`/certificate-records/${id}`),
  preview: (input: Record<string, unknown>, signal?: AbortSignal) => api.post<{ data: { calc: Calc } }>("/certificate-records/preview", input, { signal }).then((r) => r.data.calc),
  gradeScale: (signal?: AbortSignal) => api.get<{ data: GradeScaleData }>("/certificate-records/grade-scale", { signal }).then((r) => r.data),
  checkCode: (query: { student_code: string; ignore_id?: number }, signal?: AbortSignal) =>
    api.get<{ data: { existing: { id: number; student_code: string; name: string } | null } }>("/certificate-records/check-code", { query, signal }).then((r) => r.data.existing),
  /** Details of the student with this ID, to pre-fill a new record; null when the ID is not in the system. */
  fromStudent: (query: { student_code: string }, signal?: AbortSignal) =>
    api.get<{ data: Record<string, string | number | null> | null }>("/certificate-records/from-student", { query, signal }).then((r) => r.data),
  setupSubjects: (query: { source: SetupSource; semester: number; major: string; degree: string; batch: string }, signal?: AbortSignal) =>
    api.get<{ data: SetupSubject[]; message: string | null }>("/certificate-records/setup-subjects", { query, signal }),
};

/** The 14 required detail keys. Keep in step with CertificateRecord::REQUIRED in the backend. */
export const REQUIRED_KEYS = [
  "en_surname", "en_given_name", "kh_surname", "kh_given_name", "student_code", "batch", "date_of_birth",
  "place_of_birth", "current_address", "major", "academic_year", "gender", "nationality", "degree",
] as const;

/** "X of 14": the server's `missing` list is the truth (a free-text degree does not count). */
export function certificateProgress(missing: string[]) {
  return { done: REQUIRED_KEYS.length - missing.length, total: REQUIRED_KEYS.length };
}

/** Section anchors, so "Edit certificate details" can open the page at the first missing field. */
export const FIELD_INPUT_ID: Record<string, string> = Object.fromEntries(REQUIRED_KEYS.map((k) => [k, `f-${k}`]));

export const DEGREES = [
  { value: "Associate", label: "Associate · បរិញ្ញាបត្ររង" },
  { value: "Bachelor", label: "Bachelor · បរិញ្ញាបត្រ" },
];

export const SEMESTERS_PER_YEAR = 2;
export const semesterLabel = (no: number) => `Y${Math.ceil(no / 2)}S${((no - 1) % 2) + 1}`;
export const SPECIAL_CODES = ["IP", "WP", "W", "WF", "I", "AUD", "S", "U", "R", "TR"];

/** The order of the fields on the page: "Edit certificate details" opens at the first missing one in this order. */
export const FIRST_MISSING_ORDER = [
  "en_surname", "kh_surname", "en_given_name", "kh_given_name", "student_code", "gender", "date_of_birth", "nationality",
  "place_of_birth", "current_address", "batch", "major", "degree", "academic_year",
];
