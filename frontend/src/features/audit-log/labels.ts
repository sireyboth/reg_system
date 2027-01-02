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
  CampusTransfer: "Campus transfer",
  StudentSubjectResult: "Score",
  Letter: "Letter",
  LetterReissueRequest: "Letter reissue",
  StudentRetake: "Retake / added subject",
  StudentProblem: "Student's problem",
  StudentPhoto: "ID photo",
  StudentCardOutput: "ID card printed / exported",
  StudentUploadPass: "Special photo upload",
  StudentPortalSignIn: "ID card page sign-ins",
  StudentImport: "Student import",
  StudentExport: "Student export",
  CampusTransferExport: "Campus transfer export",
  IdCardExport: "ID card export",
  IdCardSettings: "ID card settings",
  ExamPeriod: "Exam period",
  ExamCandidate: "Exam student",
  ExamRegistration: "Exam subject",
  ExamRoom: "Exam room",
  ExamSubject: "Exam subject list",
  Lecturer: "Lecturer",
  AttendanceClass: "Attendance class",
  AttendanceRecord: "Attendance mark",
  AttendanceGrade: "Attendance class score",
  AttendanceTerm: "Attendance term",
  AcademicEvent: "Academic calendar event",
  Holiday: "Holiday",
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
  HomeNotice: "Office notice",
  HomeNoticeExport: "Office notices export",
  OfficeInfo: "Office hours and place",
  Session: "Sign-in",
  AuditLog: "Audit log",
  AuditLogExport: "Audit log export",
};

/** Field names that read better than the column name. Others are humanized ("start_date" → "Start date"). */
const FIELD_NAMES: Record<string, string> = {
  student_code: "ID", name_kh: "Khmer name", name_en: "English name", gender: "Sex", date_of_birth: "Date of birth",
  batch_id: "Batch", degree_type_id: "Degree type", shift_id: "Shift", major_id: "Major", campus_id: "Campus",
  intake_id: "Intake", class_group_id: "Group", faculty_id: "Faculty", status: "Status", registered_at: "Registered",
  phone: "Phone", father_phone: "Father's phone", mother_phone: "Mother's phone", absent_option_id: "Absent",
  paid_option_id: "PAID From ACC", account_approval_option_id: "Account Approved", account_approved_at: "Account approved date",
  current_year_level: "Year", current_semester: "Semester", category: "Tab", year_level: "Year", semester: "Semester", academic_year_id: "Academic year", note: "Note",
  is_active: "Active", is_paid: "Paid", exam_subject_id: "Subject", is_current: "Current year",
  given_name: "Given name", surname: "Surname", score: "Score", special_code: "Code", letter: "Letter",
  grade_point: "Grade point", credits: "Credits", attempt_no: "Attempt",
  letter_type: "Letter type", copy_of_type: "Copy of", urgent: "Urgent", language: "Language", cancel_reason: "Cancel reason",
  issue_date: "Issue date", printed_at: "Print list date", recipient: "Recipient", subject: "Subject", number: "Number", year: "Year",
  en_surname: "English surname", en_given_name: "English given name", kh_surname: "Khmer surname", kh_given_name: "Khmer given name",
  place_of_birth_en: "Place of birth (EN)", place_of_birth_kh: "Place of birth (KH)", current_address_en: "Address (EN)", current_address_kh: "Address (KH)",
  academic_year: "Academic year", reason: "Reason", requested_by: "Requested by", requested_at: "Requested", decided_by: "Decided by",
  decided_at: "Decided", rejection_reason: "Rejection reason", new_letter_id: "New letter", replaces_letter_id: "Replaces letter",
  transferred_from: "Transferred from",
  title_km: "Title (KH)", title_en: "Title (EN)", body_km: "Text (KH)", body_en: "Text (EN)", starts_on: "First day", ends_on: "Last day",
  weekdays: "Class day", grade_max: "Highest scores", periods_per_meeting: "Sessions a day", auto_fill: "Students added automatically",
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
