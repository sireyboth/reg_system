import { api } from "@/lib/api";

export type DashboardFilters = {
  batch_id?: string;
  campus_id?: string;
  faculty_id?: string;
  major_id?: string;
  shift_id?: string;
};

type Item = { id: number | null; label: string; total: number };
type FilterOption = { id: number; label: string };

export type RecentRegistration = {
  id: number;
  student_code: string;
  name_en: string;
  name_kh: string;
  gender: string;
  major: string | null;
  batch: string | null;
  shift: string | null;
  registered_at: string | null;
  current_term: string | null;
  term_status: string | null;
  term_status_label: string | null;
  status: string | null;
  status_label: string | null;
};

export type AccountApproval = {
  id: number;
  student_code: string;
  name_en: string;
  major: string | null;
  approval_code: string | null;
  approval: string | null;
  approved_at: string | null;
};

export type ActiveGroup = {
  batch_id: number | null;
  batch: string | null;
  major_id: number | null;
  major: string | null;
  shift_id: number | null;
  shift: string | null;
  degree_type_id: number | null;
  degree: string | null;
  counts: Record<string, number>;
  total: number;
};

/** GET /dashboard/students: every figure respects the filters. */
export type StudentDashboard = {
  generated_at: string;
  filters: { batches: FilterOption[]; campuses: FilterOption[]; faculties: FilterOption[]; majors: (FilterOption & { faculty_id: number | null })[]; shifts: FilterOption[] };
  totals: {
    registrations: number;
    students: number;
    female: number;
    male: number;
    new_last_30: number;
    new_prev_30: number;
    this_month: number;
    status_new: number;
    scholarship_students: number;
    absent: number;
    account_approved: number;
  };
  batches: { id: number; label: string; total: number; new: number }[];
  gender_by_faculty: { id: number; label: string; female: number; male: number }[];
  monthly: { month: string; label: string; total: number }[];
  weekly: { week: string; total: number }[];
  majors: { id: number; label: string; faculty_id: number | null; total: number }[];
  term_status: { with_term: number; without_term: number; items: { code: string; label: string; total: number }[] };
  /** ACTIVE = current semester status is Active, Campus Move In, Re-enrolled or Unpaid. */
  active_groups: {
    statuses: { code: string; label: string }[];
    totals: Record<string, number>;
    total: number;
    rows: ActiveGroup[];
  };
  breakdowns: { shift: Item[]; degree: Item[]; year: Item[]; paid: Item[] };
  high_school: {
    results: { code: string | null; label: string; total: number }[];
    grades: { grade: string; total: number }[];
  };
  scholarships: { code: string; label: string; label_kh: string; total: number }[];
  account_approvals: AccountApproval[];
  recent: RecentRegistration[];
};

export const dashboardApi = {
  students: (filters: DashboardFilters, signal?: AbortSignal) => api.get<StudentDashboard>("/dashboard/students", { query: filters, signal }),
};
