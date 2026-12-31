import { downloadFile } from "@/features/students/api";
import type { AbsenceRule } from "@/features/attendance/student-report-text";
import { api } from "@/lib/api";

/** What /home shows to everyone (backend PublicStudentHomeController). office: null until the office fills it in. */
export type StudentHome = {
  notices: { id: number; title_km: string; title_en: string; body_km: string; body_en: string; date: string }[];
  office: {
    weekday_hours: string | null;
    weekend_hours: string | null;
    weekend_closed: boolean;
    places: { campus_km: string; campus_en: string; place_km: string; place_en: string }[];
  } | null;
  absence_rules: AbsenceRule[];
};

export type NoticeState = "showing" | "planned" | "ended";
export type NoticeInput = { title_km: string; title_en: string; body_km: string; body_en: string; starts_on: string; ends_on: string };
export type Notice = Omit<NoticeInput, "title_en" | "body_en"> & { id: number; title_en: string | null; body_en: string | null; state: NoticeState; created_by: string | null };

export type OfficePlace = { campus_id: number; place_km: string | null; place_en: string | null };
export type OfficeInfo = { weekday_hours: string | null; weekend_hours: string | null; weekend_closed: boolean; places: OfficePlace[] };
export type OfficeInfoAnswer = { data: OfficeInfo; campuses: { id: number; name_en: string; name_kh: string | null }[] };

export const studentHomeApi = {
  show: (signal?: AbortSignal) => api.get<{ data: StudentHome }>("/public/student-home", { skipAuthRedirect: true, signal }).then((r) => r.data),

  notices: (query: { state: NoticeState | ""; page: number }, signal?: AbortSignal) =>
    api.get<{ data: Notice[]; meta: { last_page: number; total: number } }>("/home-notices", { query, signal }),
  addNotice: (input: NoticeInput) => api.post("/home-notices", input),
  updateNotice: (id: number, input: NoticeInput) => api.put(`/home-notices/${id}`, input),
  removeNotice: (id: number) => api.delete(`/home-notices/${id}`),
  exportNotices: (state: NoticeState | "") => downloadFile("/home-notices/export", { state: state || undefined }, "office-notices.xlsx"),

  office: (signal?: AbortSignal) => api.get<OfficeInfoAnswer>("/office-info", { signal }),
  saveOffice: (input: OfficeInfo) => api.put<OfficeInfoAnswer>("/office-info", input),
};
