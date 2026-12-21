import { downloadFile } from "@/features/students/api";
import { api } from "@/lib/api";
import { openBlob } from "./api";

type LookupBrief = { code: string | null; name_en: string; name_kh: string | null };

/** Who the student was when the contract was made (copied onto it, so the paper never changes). */
export type ContractStudent = {
  student_code: string;
  name_kh: string | null;
  name_en: string;
  gender: string | null;
  date_of_birth: string | null;
  major: LookupBrief | null;
  batch: LookupBrief | null;
  campus: LookupBrief | null;
  shift: LookupBrief | null;
};

export type StudentContract = {
  id: number;
  reference: string;
  student_id: number;
  student: ContractStudent;
  academic_year: (LookupBrief & { id: number }) | null;
  year_level: number;
  semester: number;
  phone: string;
  contract_date: string;
  acknowledgement: string;
  promise: string;
  attachment: { name: string; mime: string; size: number } | null;
  is_special: boolean;
  special_reason: string | null;
  created_by: string | null;
  created_at: string;
};

/** The picked student, ready for the form, with the contracts their student ID already has. */
export type ContractFormStudent = ContractStudent & {
  id: number;
  phone: string | null;
  year_level: number | null;
  semester: number | null;
  contracts: { id: number; reference: string; contract_date: string; is_special: boolean }[];
};

export type ContractForm = {
  student_id: number;
  academic_year_id: number;
  year_level: number;
  semester: number;
  phone: string;
  contract_date: string;
  acknowledgement: string;
  promise: string;
  special_reason: string;
  score_record: File | null;
};

export type ContractQuery = { search: string; special: boolean; page: number; per_page: number };

export type ContractPage = {
  data: StudentContract[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
  counts: { total: number; this_month: number; special: number };
};

export const contractsApi = {
  list: ({ special, ...query }: ContractQuery, signal?: AbortSignal) =>
    api.get<ContractPage>("/digital-docs/contracts", { query: { ...query, special: special ? 1 : undefined }, signal }),

  get: (id: number, signal?: AbortSignal) => api.get<{ data: StudentContract }>(`/digital-docs/contracts/${id}`, { signal }).then((r) => r.data),

  student: (studentId: number, signal?: AbortSignal) =>
    api.get<{ data: ContractFormStudent }>(`/digital-docs/contracts/student/${studentId}`, { signal }).then((r) => r.data),

  create: (form: ContractForm) => {
    const body = new FormData();
    body.append("student_id", String(form.student_id));
    body.append("academic_year_id", String(form.academic_year_id));
    body.append("year_level", String(form.year_level));
    body.append("semester", String(form.semester));
    body.append("phone", form.phone);
    body.append("contract_date", form.contract_date);
    body.append("acknowledgement", form.acknowledgement);
    body.append("promise", form.promise);
    if (form.special_reason.trim()) body.append("special_reason", form.special_reason);
    if (form.score_record) body.append("score_record", form.score_record);
    return api.post<{ data: StudentContract }>("/digital-docs/contracts", body, { timeoutMs: 90_000 }).then((r) => r.data);
  },

  remove: (id: number) => api.delete(`/digital-docs/contracts/${id}`),

  /** Opens the score record in a new tab, through the API (the file itself is private). */
  openAttachment: (id: number) => openBlob(`/digital-docs/contracts/${id}/attachment`),

  /** Downloads the list as .xlsx with the same tab and search as on screen. */
  export: ({ search, special }: Pick<ContractQuery, "search" | "special">) =>
    downloadFile("/digital-docs/contracts/export", { search, special: special ? "1" : undefined }, "contracts.xlsx"),
};

/** Print page of one contract (no app shell). */
export const contractPrintPath = (id: number) => `/digital-docs/contracts/${id}/print`;
