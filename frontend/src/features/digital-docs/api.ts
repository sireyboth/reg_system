import { publicLangHeaders } from "@/components/public/public-language";
import { appConfig } from "@/config/app";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/api/errors";
import { downloadFile, type Lookup } from "@/features/students/api";

export type RequestType = "drop_out" | "long_leave";
export type RequestStatus = "pending" | "approved" | "rejected";

/** One registration (ID + Major + Batch) of the signed-in student (backend PortalRegistrationResource). */
export type PortalRegistration = {
  id: number;
  student_code: string;
  name_en: string;
  name_kh: string | null;
  phone: string | null;
  major: Lookup | null;
  faculty: Lookup | null;
  batch: Lookup | null;
  campus: Lookup | null;
  shift: Lookup | null;
  year_level: number | null;
  semester: number | null;
  deleted: boolean;
};

export type PortalProfile = {
  student_code: string;
  /** Newest first. Usually one; a student in two majors or a re-joiner has several. */
  registrations: PortalRegistration[];
};

/** A request as the student sees it (backend StudentRequestResource). */
export type StudentRequest = {
  id: number;
  reference: string;
  type: RequestType;
  type_label: { en: string; km: string };
  /** Path of the public page the QR code opens, e.g. "/docs/check/AbC…". */
  check_path: string;
  status: RequestStatus;
  phone: string;
  /** YYYY-MM-DD */
  request_date: string;
  /** Long Leave only: YYYY-MM-DD the student comes back. */
  return_date: string | null;
  reason: string;
  attachment: { name: string; mime: string; size: number };
  submitted_at: string;
  decided_at: string | null;
  decided_by_name: string | null;
  decision_note: string | null;
  student: PortalRegistration | null;
};

/** Staff see two more fields. */
export type StaffStudentRequest = StudentRequest & {
  /** Phone on the student record, to compare with the one typed on the form. */
  phone_on_file: string | null;
  /** The signed-in user who recorded the decision (decided_by_name is the name they typed). */
  decided_by_user: string | null;
};

export type RequestForm = {
  type: RequestType;
  student_id: number;
  phone: string;
  request_date: string;
  /** Long Leave only. */
  return_date?: string;
  reason: string;
  attachment: File;
};

/** Public QR page (backend PublicRequestCheckController). */
export type RequestCheck = {
  reference: string;
  type: RequestType;
  type_label: { en: string; km: string };
  status: RequestStatus;
  request_date: string;
  return_date: string | null;
  submitted_at: string;
  decided_at: string | null;
  decided_by_name: string | null;
  student: { student_code: string; name_en: string; name_kh: string | null; major: { name_en: string; name_kh: string | null } | null; batch: string | null };
};

/** Path of the student portal; share it with SharePublicLink. */
export const DOCS_PORTAL_PATH = "/docs";

/* ───────────────────────── Student portal (token sign-in) ───────────────────────── */

/**
 * The sign-in token, kept for this browser tab only (sessionStorage), so a shared or borrowed phone
 * does not stay signed in once the tab is closed. The server also ends it after a few hours.
 */
const TOKEN_KEY = "docs-portal-token";
export const docsSession = {
  save: (token: string) => sessionStorage.setItem(TOKEN_KEY, token),
  load: (): string | null => sessionStorage.getItem(TOKEN_KEY),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

/** Read per request, so the server answers in the language the student picked. */
const publicOptions = () => ({ skipAuthRedirect: true, headers: publicLangHeaders() }) as const;
const signedIn = (token: string) => ({ skipAuthRedirect: true, headers: { ...publicLangHeaders(), Authorization: `Bearer ${token}` } }) as const;

export const docsPortalApi = {
  login: (student_code: string, password: string) =>
    api.post<{ token: string; data: PortalProfile }>("/public/docs/login", { student_code, password }, publicOptions()),

  me: (token: string) => api.get<{ data: PortalProfile }>("/public/docs/me", signedIn(token)).then((r) => r.data),

  logout: (token: string) => api.post("/public/docs/logout", undefined, signedIn(token)),


  requests: (token: string) => api.get<{ data: StudentRequest[] }>("/public/docs/requests", signedIn(token)).then((r) => r.data),

  submit: (token: string, form: RequestForm) => {
    const body = new FormData();
    body.append("type", form.type);
    body.append("student_id", String(form.student_id));
    body.append("phone", form.phone);
    body.append("request_date", form.request_date);
    if (form.return_date) body.append("return_date", form.return_date);
    body.append("reason", form.reason);
    body.append("attachment", form.attachment);
    body.append("acknowledged", "1");
    // 90 s: a photo of a paper on a slow phone connection.
    return api.post<{ data: StudentRequest }>("/public/docs/requests", body, { ...signedIn(token), timeoutMs: 90_000 }).then((r) => r.data);
  },

  /** Opens the student's own attachment in a new tab (fetched with the token, so it stays private). */
  openAttachment: (token: string, id: number) => openBlob(`/public/docs/requests/${id}/attachment`, { Authorization: `Bearer ${token}` }),
};

export const requestCheckApi = {
  get: (token: string) => api.get<{ data: RequestCheck }>(`/public/docs-check/${encodeURIComponent(token)}`, publicOptions()).then((r) => r.data),
};

/* ───────────────────────── Staff ───────────────────────── */

export type StaffRequestQuery = {
  type?: RequestType;
  status: RequestStatus | "all";
  search: string;
  page: number;
  per_page: number;
};

export type StaffRequestPage = {
  data: StaffStudentRequest[];
  meta: { current_page: number; last_page: number; per_page: number; total: number };
  counts: Record<RequestStatus, number>;
};

export const staffRequestsApi = {
  list: (query: StaffRequestQuery, signal?: AbortSignal) => api.get<StaffRequestPage>("/digital-docs/requests", { query, signal }),

  decide: (id: number, input: { status: "approved" | "rejected"; decided_by_name: string; decision_note: string }) =>
    api.put<{ data: StaffStudentRequest }>(`/digital-docs/requests/${id}/decision`, input).then((r) => r.data),


  /** Opens the attachment in a new tab, through the API (the file itself is private). */
  openAttachment: (id: number) => openBlob(`/digital-docs/requests/${id}/attachment`),

  /** Downloads the list as .xlsx with the same type, tab and search as on screen. */
  export: ({ type, status, search }: Pick<StaffRequestQuery, "type" | "status" | "search">) =>
    downloadFile("/digital-docs/requests/export", { type, status, search }, "requests.xlsx"),
};

/**
 * Fetches a private file through the API and opens it in a new tab. The tab is opened first, from the
 * click itself, so pop-up blockers allow it; it is closed again if the file cannot be loaded.
 */
export async function openBlob(path: string, headers: Record<string, string> = {}): Promise<void> {
  const tab = window.open("", "_blank");
  try {
    const res = await fetch(`${appConfig.apiUrl}${path}`, {
      credentials: "include",
      headers: { Accept: "*/*", "X-Requested-With": "XMLHttpRequest", ...headers },
    });
    if (!res.ok) throw new ApiError(res.status === 404 ? "The attachment was not found." : "Could not open the attachment.", { status: res.status });
    const url = URL.createObjectURL(await res.blob());
    if (tab) tab.location.href = url;
    else window.location.href = url;
    // Long enough for the new tab to load it.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    tab?.close();
    throw err;
  }
}

/** "1.2 MB" / "350 KB". */
export function fileSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
