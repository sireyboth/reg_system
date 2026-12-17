import { appConfig } from "@/config/app";
import { api, ApiError } from "@/lib/api";

// ---- Dropdown data (/lookups) ---------------------------------------------------------------

export type Lookup = { id: number; code: string | null; name_en: string; name_kh: string | null };
export type Option = { id: number; type: string; code: string; name_en: string; name_kh: string | null };
export type FixedOption = { value: string; en: string; kh: string };

export type OptionType = "student_status" | "term_status" | "absent" | "paid_from_acc" | "account_approval";

export type Lookups = {
  campuses: Lookup[];
  faculties: Lookup[];
  majors: (Lookup & { faculty_id: number })[];
  degree_types: (Lookup & { duration_years: number | null })[];
  shifts: Lookup[];
  batches: (Lookup & { start_year: number | null })[];
  intakes: Lookup[];
  academic_years: (Lookup & { is_current: boolean })[];
  class_groups: (Lookup & { major_id: number | null; year_level: number | null })[];
  options: Record<OptionType, Option[]>;
  genders: FixedOption[];
  marital_statuses: FixedOption[];
  high_school_tracks: FixedOption[];
  exam_results: FixedOption[];
  exam_grades: string[];
  scholarship_sources: FixedOption[];
  option_types: FixedOption[];
  max_year_level: number;
  semesters_per_year: number;
};

// ---- Students --------------------------------------------------------------------------------

export type StudentListItem = {
  id: number;
  student_code: string;
  name_kh: string;
  name_en: string;
  gender: "M" | "F";
  date_of_birth: string | null;
  age: number | null;
  status: string | null;
  registered_at: string | null;
  current_year_level: number | null;
  current_semester: number | null;
  current_term: string | null;
  /** Status of the current semester's term record (only filled on the list endpoint). */
  current_term_status?: string | null;
  batch: Lookup | null;
  degree_type: Lookup | null;
  shift: Lookup | null;
  major: Lookup | null;
  faculty: Lookup | null;
  campus: Lookup | null;
  intake: Lookup | null;
  class_group: Lookup | null;
  batch_id: number;
  degree_type_id: number | null;
  shift_id: number;
  major_id: number;
  campus_id: number;
  intake_id: number | null;
  class_group_id: number | null;
  phone: string | null;
};

export type TermRecord = {
  id: number;
  label: string;
  year_level: number;
  semester: number;
  academic_year_id: number | null;
  academic_year: Lookup | null;
  class_group_id: number | null;
  class_group: Lookup | null;
  status: string;
  registered_at: string | null;
  note: string | null;
};

export type Scholarship = {
  id: number;
  source: string;
  discount: string | null;
  scholarship_type: string | null;
  year_level: number | null;
  semester: number | null;
  is_approved: boolean;
  approved_at: string | null;
  note: string | null;
};

export type PreviousEducation = {
  high_school: string | null;
  track: string | null;
  exam_result: string | null;
  exam_year: number | null;
  certificate_no: string | null;
  grade: string | null;
  overall_score: string | null;
};

export type Transfer = {
  from_school: string | null;
  old_major: string | null;
  new_major_id: number | null;
  new_major: Lookup | null;
  entry_year_level: number | null;
  entry_semester: number | null;
  note: string | null;
};

export type StudentDetail = StudentListItem & {
  /** ID card photo, or null. */
  photo_url: string | null;
  nationality: string | null;
  father_phone: string | null;
  mother_phone: string | null;
  place_of_birth: string | null;
  address: string | null;
  occupation: string | null;
  marital_status: string | null;
  absent_option_id: number | null;
  paid_option_id: number | null;
  absent: Lookup | null;
  paid_from_acc: Lookup | null;
  account_approval_option_id: number | null;
  account_approval: Lookup | null;
  account_approved_at: string | null;
  note: string | null;
  previous_education: PreviousEducation | null;
  transfer: Transfer | null;
  term_records: TermRecord[];
  scholarships: Scholarship[];
  status_histories: {
    id: number;
    from_status: string | null;
    to_status: string | null;
    reason: string | null;
    effective_date: string | null;
    changed_by: string | null;
  }[];
  created_by: string | null;
  created_at: string | null;
  updated_at: string | null;
};

export type ActivityEntry = {
  id: number;
  record_type: string;
  record_id: number;
  event: "created" | "updated" | "deleted" | "restored";
  old: Record<string, unknown> | null;
  new: Record<string, unknown> | null;
  causer: string | null;
  created_at: string | null;
};

export type Paginated<T> = {
  data: T[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
};

export type StudentFilters = {
  search?: string;
  faculty_id?: string;
  major_id?: string;
  batch_id?: string;
  campus_id?: string;
  shift_id?: string;
  degree_type_id?: string;
  intake_id?: string;
  status?: string;
  term_status?: string;
  gender?: string;
  year_level?: string;
  semester?: string;
  trashed?: string;
  /** Only these students, as a comma list: used to export the ticked rows. */
  ids?: string;
};

/** What a bulk action did. `skipped` rows were refused (e.g. restoring would duplicate ID + major + batch). */
export type BulkResult = {
  requested: number;
  done: number;
  unchanged: number;
  not_found: number;
  skipped: { id: number; student_code: string; message: string }[];
};

export type StudentQuery = StudentFilters & {
  page?: number;
  per_page?: number;
  sort?: string;
  direction?: "asc" | "desc";
};

/** Form payload: values are strings ("" = blank); Laravel accepts numeric strings for integer fields. */
export type StudentInput = Record<string, unknown>;

// ---- Import ------------------------------------------------------------------------------------

export type ImportRowMessage = {
  row: number;
  student_code: string | null;
  name: string | null;
  messages: string[];
  /** The row's cells as written in the file (rejected rows only), in the order of `headers`. */
  values?: (string | null)[];
};

export type ImportReport = {
  dry_run: boolean;
  mode: "create" | "update";
  fatal: string | null;
  total_rows: number;
  created: number;
  updated: number;
  failed: number;
  warning_rows: number;
  /** Student's Problem import only: students registered because they were not in the list. */
  students_created?: number;
  /** Rows listed in errors / warnings are capped at this many. */
  details_limit: number;
  /** The file's header row as written. */
  headers: (string | null)[];
  errors: ImportRowMessage[];
  warnings: ImportRowMessage[];
  created_setup: Record<string, string[]>;
};

// ---- Setup lists ---------------------------------------------------------------------------------

export type SetupItem = Lookup & {
  is_active: boolean;
  sort_order: number;
  [extra: string]: unknown;
};

export const studentsApi = {
  lookups: (signal?: AbortSignal) => api.get<Lookups>("/lookups", { signal }),

  list: (query: StudentQuery, signal?: AbortSignal) => api.get<Paginated<StudentListItem>>("/students", { query, signal }),
  get: (id: number, signal?: AbortSignal) => api.get<{ data: StudentDetail }>(`/students/${id}`, { signal }).then((r) => r.data),
  create: (input: StudentInput) => api.post<{ data: StudentDetail }>("/students", input).then((r) => r.data),
  update: (id: number, input: StudentInput) => api.put<{ data: StudentDetail }>(`/students/${id}`, input).then((r) => r.data),
  remove: (id: number) => api.delete(`/students/${id}`),
  restore: (id: number) => api.post<{ data: StudentDetail }>(`/students/${id}/restore`),
  bulkStatus: (ids: number[], input: { status: string; reason?: string; effective_date?: string }) =>
    api.post<BulkResult>("/students/bulk/status", { ids, ...input }),
  bulkDelete: (ids: number[]) => api.post<BulkResult>("/students/bulk/delete", { ids }),
  bulkRestore: (ids: number[]) => api.post<BulkResult>("/students/bulk/restore", { ids }),
  activity: (id: number, page: number, signal?: AbortSignal) =>
    api.get<Paginated<ActivityEntry> & { last_page: number; total: number }>(`/students/${id}/activity`, { query: { page }, signal }),

  saveTerm: (studentId: number, input: Record<string, unknown>, termId?: number) =>
    termId
      ? api.put(`/students/${studentId}/term-records/${termId}`, input)
      : api.post(`/students/${studentId}/term-records`, input),
  deleteTerm: (studentId: number, termId: number) => api.delete(`/students/${studentId}/term-records/${termId}`),

  saveScholarship: (studentId: number, input: Record<string, unknown>, id?: number) =>
    id ? api.put(`/students/${studentId}/scholarships/${id}`, input) : api.post(`/students/${studentId}/scholarships`, input),
  deleteScholarship: (studentId: number, id: number) => api.delete(`/students/${studentId}/scholarships/${id}`),

  import: (file: File, mode: "create" | "update", dryRun: boolean, createMissing: boolean) => {
    const body = new FormData();
    body.append("file", file);
    body.append("mode", mode);
    body.append("dry_run", dryRun ? "1" : "0");
    body.append("create_missing", createMissing ? "1" : "0");
    return api.post<ImportReport>("/students/import", body, { timeoutMs: 10 * 60_000 });
  },

  setupList: (type: string, signal?: AbortSignal) => api.get<{ data: SetupItem[] }>(`/setup/${type}`, { signal }).then((r) => r.data),
  setupSave: (type: string, input: Record<string, unknown>, id?: number) =>
    id ? api.put(`/setup/${type}/${id}`, input) : api.post(`/setup/${type}`, input),
  setupDelete: (type: string, id: number) => api.delete(`/setup/${type}/${id}`),

  /** Excel (every sheet it recognises), CSV (into `list`) or JSON. dryRun = preview only. */
  setupImport: (file: File, options: { dryRun: boolean; overwrite: boolean; list?: string }) => {
    const body = new FormData();
    body.append("file", file);
    body.append("dry_run", options.dryRun ? "1" : "0");
    body.append("overwrite", options.overwrite ? "1" : "0");
    if (options.list) body.append("list", options.list);
    return api.post<SetupImportReport>("/setup-import", body, { timeoutMs: 5 * 60_000 });
  },
};

export type SetupImportReport = {
  dry_run: boolean;
  overwrite: boolean;
  fatal: string | null;
  lists: { list: string; created: number; updated: number; skipped: number }[];
  problems: { list: string; row: number | null; name: string | null; message: string }[];
  ignored_sheets: string[];
};

/**
 * Downloads a file from the API with the session cookie (the shared client only handles JSON),
 * then saves it through a temporary link.
 */
export async function downloadFile(path: string, query: Record<string, string | undefined>, fallbackName: string) {
  const url = new URL(`${appConfig.apiUrl}${path}`);
  for (const [key, value] of Object.entries(query)) if (value) url.searchParams.set(key, value);

  let res: Response;
  try {
    res = await fetch(url, { credentials: "include", headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" } });
  } catch {
    throw new ApiError("Unable to reach the server. Check your connection and try again.", { status: 0 });
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError((data as { message?: string }).message || `Download failed (${res.status}).`, { status: res.status });
  }

  const name = /filename="?([^";]+)"?/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
  const blob = await res.blob();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
