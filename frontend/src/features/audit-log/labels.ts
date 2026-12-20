import type { Lookups } from "@/features/students/api";

/**
 * How logged changes read on screen. Shared by the Audit Log page and a student's Change log tab,
 * so a field has the same name everywhere. The values come from backend activity_logs rows.
 */

/** The backend writes this instead of a hidden value (a password): it changed, but never what to. */
export const HIDDEN_VALUE = "[hidden]";

/** Display name of each record_type the backend writes. Unknown types show as they are. */
export const RECORD_NAMES: Record<string, string> = {
  Student: "Student",
  StudentTermRecord: "Semester",
  StudentScholarship: "Scholarship",
  StudentPreviousEducation: "High school",
  StudentTransfer: "Transfer",
  StudentRetake: "Retake / added subject",
  StudentProblem: "Student's problem",
  StudentPhoto: "ID photo",
  StudentImport: "Student import",
  StudentExport: "Student export",
  IdCardExport: "ID card export",
  IdCardSettings: "ID card settings",
  ExamPeriod: "Exam period",
  ExamCandidate: "Exam student",
  ExamRegistration: "Exam subject",
  ExamRoom: "Exam room",
  ExamSubject: "Exam subject list",
  Lecturer: "Lecturer",
  AcademicYear: "Academic year",
  Batch: "Batch",
  Campus: "Campus",
  ClassGroup: "Group",
  DegreeType: "Degree type",
  Faculty: "Faculty",
  Intake: "Intake",
  LookupOption: "List option",
  Major: "Major",
  Shift: "Shift",
  User: "User account",
  UserAccess: "Roles & campuses",
  Role: "Role",
  RolePermissions: "Role permissions",
  Session: "Sign-in",
  AuditLog: "Audit log",
};

/** Field names that read better than the column name. Others are humanized ("start_date" → "Start date"). */
const FIELD_NAMES: Record<string, string> = {
  student_code: "ID", name_kh: "Khmer name", name_en: "English name", gender: "Sex", date_of_birth: "Date of birth",
  batch_id: "Batch", degree_type_id: "Degree type", shift_id: "Shift", major_id: "Major", campus_id: "Campus",
  intake_id: "Intake", class_group_id: "Group", faculty_id: "Faculty", status: "Status", registered_at: "Registered",
  phone: "Phone", father_phone: "Father's phone", mother_phone: "Mother's phone", absent_option_id: "Absent",
  paid_option_id: "PAID From ACC", account_approval_option_id: "Account Approved", account_approved_at: "Account approved date",
  year_level: "Year", semester: "Semester", academic_year_id: "Academic year", note: "Note",
  is_active: "Active", is_paid: "Paid", exam_subject_id: "Subject", is_current: "Current year",
  roles: "Roles", campuses: "Campuses", permissions: "Permissions", total_rows: "Rows in file", rows: "Rows",
};

export function fieldName(field: string): string {
  if (FIELD_NAMES[field]) return FIELD_NAMES[field];
  const words = field.replace(/_id$/, "").replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

type Named = { id: number; name_en: string; code: string | null };

/** Columns that hold an id, and the lookup list that names it. */
const ID_FIELDS: Record<string, (L: Lookups) => Named[]> = {
  batch_id: (L) => L.batches.map((b) => ({ ...b, name_en: b.code ?? b.name_en })),
  major_id: (L) => L.majors,
  shift_id: (L) => L.shifts,
  campus_id: (L) => L.campuses,
  intake_id: (L) => L.intakes,
  faculty_id: (L) => L.faculties,
  degree_type_id: (L) => L.degree_types,
  class_group_id: (L) => L.class_groups,
  academic_year_id: (L) => L.academic_years,
  absent_option_id: (L) => L.options.absent.map((o) => ({ ...o, code: null })),
  paid_option_id: (L) => L.options.paid_from_acc.map((o) => ({ ...o, code: null })),
  account_approval_option_id: (L) => L.options.account_approval.map((o) => ({ ...o, code: null })),
};

/**
 * One logged value as text: ids as names (when the lookups are loaded), lists joined, yes/no for
 * booleans, "blank" for empty. `lookups` is optional so the page still works without them.
 */
export function formatValue(field: string, value: unknown, lookups?: Lookups): string {
  if (value === HIDDEN_VALUE) return "hidden";
  if (Array.isArray(value)) {
    if (value.length === 0) return field === "campuses" ? "All campuses" : "none";
    return value.join(", ");
  }
  if (value === null || value === undefined || value === "") return "blank";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") {
    const parts = Object.entries(value as Record<string, unknown>).map(([k, v]) => `${fieldName(k)}: ${formatValue(k, v, lookups)}`);
    return parts.length ? parts.join(" · ") : "none";
  }
  // A student's status (new/old) and a semester's status (active, unpaid...) use different code lists
  // that never share a code, so both are searched.
  if (lookups && field === "status") {
    const option = [...lookups.options.term_status, ...lookups.options.student_status].find((o) => o.code === value);
    if (option) return option.name_en;
  }
  if (lookups && ID_FIELDS[field]) {
    const found = ID_FIELDS[field](lookups).find((item) => item.id === Number(value));
    if (found) return found.name_en;
  }
  return String(value);
}

/** For list fields (roles, permissions): what was added and what was removed. */
export function listChanges(oldValue: unknown, newValue: unknown): { added: string[]; removed: string[] } | null {
  if (!Array.isArray(oldValue) || !Array.isArray(newValue)) return null;
  const before = new Set(oldValue.map(String));
  const after = new Set(newValue.map(String));
  return {
    added: [...after].filter((v) => !before.has(v)),
    removed: [...before].filter((v) => !after.has(v)),
  };
}
