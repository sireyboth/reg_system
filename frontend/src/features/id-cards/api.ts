import { api } from "@/lib/api";
import type { Lookup, Paginated } from "@/features/students/api";

/** Exactly what is printed on a card (backend IdCardResource). */
export type IdCardData = {
  id: number;
  student_code: string;
  name_en: string;
  name_kh: string;
  major: Lookup | null;
  faculty: Lookup | null;
  shift: Lookup | null;
  photo_url: string | null;
  qr_value: string;
  /** YYYY-MM-DD, the day the card is generated. */
  issue_date: string;
};

export type IdCardFilters = {
  search?: string;
  faculty_id?: string;
  major_id?: string;
  batch_id?: string;
  shift_id?: string;
  year_level?: string;
  semester?: string;
  has_photo?: string;
};

export type IdCardQuery = IdCardFilters & { page?: number; per_page?: number };

/** Most cards one print run may contain (backend limit). */
export const MAX_PRINT_CARDS = 500;

export const idCardsApi = {
  list: (query: IdCardQuery, signal?: AbortSignal) => api.get<Paginated<IdCardData>>("/id-cards", { query, signal }),

  uploadPhoto: (studentId: number, file: File) => {
    const body = new FormData();
    body.append("photo", file);
    return api.post<{ data: IdCardData }>(`/id-cards/${studentId}/photo`, body).then((r) => r.data);
  },
  deletePhoto: (studentId: number) => api.delete(`/id-cards/${studentId}/photo`),
};

// ---- Public photo upload (no login) ----------------------------------------------------------

/** The public page gets exactly the card fields, for the student to review. */
export type PublicStudent = IdCardData;

export const publicPhotoApi = {
  lookup: (student_code: string) =>
    api.post<{ data: PublicStudent }>("/public/id-photo/lookup", { student_code }, { skipAuthRedirect: true }).then((r) => r.data),

  upload: (student_code: string, photo: File) => {
    const body = new FormData();
    body.append("student_code", student_code);
    body.append("photo", photo);
    return api.post<{ data: PublicStudent }>("/public/id-photo/upload", body, { skipAuthRedirect: true }).then((r) => r.data);
  },
};

/** Address of the public upload page, to share with students. */
export function publicUploadUrl(): string {
  return typeof window === "undefined" ? "/id-photo" : `${window.location.origin}/id-photo`;
}

