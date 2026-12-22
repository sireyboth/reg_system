import { publicLangHeaders } from "@/components/public/public-language";
import { api } from "@/lib/api";
import { appConfig } from "@/config/app";
import { downloadFile, type Lookup, type Paginated } from "@/features/students/api";

/** Which card artwork a student gets (backend config students.id_card_designs). */
export type CardDesign = "bachelor" | "master" | "phd";

/** Exactly what is printed on a card (backend IdCardResource). */
export type IdCardData = {
  id: number;
  student_code: string;
  name_en: string;
  name_kh: string;
  major: Lookup | null;
  faculty: Lookup | null;
  shift: Lookup | null;
  campus: Lookup | null;
  batch: Lookup | null;
  year_level: number | null;
  semester: number | null;
  photo_url: string | null;
  qr_value: string;
  /** YYYY-MM-DD, the day the card is generated. */
  issue_date: string;
  /** Card artwork, from the degree type: Bachelor blue, Master green, PhD gold. */
  design: CardDesign;
  /** Status code of the current semester (active, dropout, deferred...), or null when there is none. Not printed. */
  term_status: string | null;
  /**
   * Whether the card may be printed and scans as valid: the student studies this semester (Active,
   * Re-enrolled, Unpaid, Campus Move In). Dropped-out, deferred, moved-out or graduated: false.
   */
  card_valid: boolean;
};

export type IdCardFilters = {
  search?: string;
  campus_id?: string;
  faculty_id?: string;
  major_id?: string;
  batch_id?: string;
  shift_id?: string;
  year_level?: string;
  semester?: string;
  has_photo?: string;
  /** "1" valid cards only, "0" invalid only. */
  card_valid?: string;
  /** Photo submitted on or after this instant (ISO); see dayStart. */
  uploaded_from?: string;
  /** Photo submitted before this instant (ISO): the start of the day after the last picked day. */
  uploaded_to?: string;
};

/** Whether students may upload photos on the public portal (backend PhotoUploadWindow). */
export type IdCardSettings = {
  /** The on/off switch. */
  student_uploads_open: boolean;
  /** Optional collection period (ISO instants): open from `opens_at`, closed from `closes_at` (the start of the day after the last day). */
  opens_at: string | null;
  closes_at: string | null;
  /** What students get right now: the switch and the dates together. */
  accepting_now: boolean;
  /** When and by whom it was last switched; null while it was never changed (open by default). */
  updated_at: string | null;
  updated_by: string | null;
};

export type IdCardQuery = IdCardFilters & {
  page?: number;
  per_page?: number;
  sort?: string;
  direction?: "asc" | "desc";
  /** Only these students (the ticked rows). */
  ids?: number[];
};

/** Most cards one print run may contain (backend limit). */
export const MAX_PRINT_CARDS = 500;

export const idCardsApi = {
  list: ({ ids, ...query }: IdCardQuery, signal?: AbortSignal) =>
    api.get<Paginated<IdCardData>>("/id-cards", { query: { ...query, "ids[]": ids }, signal }),

  /** Downloads the matching students (or just `ids`) as .xlsx. */
  exportExcel: ({ ids, ...query }: Omit<IdCardQuery, "page" | "per_page">) => {
    const idParams = (ids ?? []).map((id) => `ids[]=${id}`).join("&");
    return downloadFile(`/id-cards/export${idParams ? `?${idParams}` : ""}`, query, "id-cards.xlsx");
  },

  /**
   * The photo as a data URL, fetched through the API (which sends CORS headers, unlike /storage),
   * so the PDF export can draw it.
   */
  photoDataUrl: async (studentId: number): Promise<string | null> => {
    const res = await fetch(`${appConfig.apiUrl}/id-cards/${studentId}/photo`, { credentials: "include", headers: { "X-Requested-With": "XMLHttpRequest" } });
    if (!res.ok) return null;
    const blob = await res.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  },

  settings: (signal?: AbortSignal) => api.get<{ data: IdCardSettings }>("/id-cards/settings", { signal }).then((r) => r.data),

  updateSettings: (settings: Pick<IdCardSettings, "student_uploads_open" | "opens_at" | "closes_at">) =>
    api.put<{ data: IdCardSettings }>("/id-cards/settings", settings).then((r) => r.data),

  uploadPhoto: (studentId: number, file: File) => {
    const body = new FormData();
    body.append("photo", file);
    return api.post<{ data: IdCardData }>(`/id-cards/${studentId}/photo`, body).then((r) => r.data);
  },
};

// ---- Student ID card portal (student ID + shared password, no accounts) ----------------------

/** The portal gets exactly the card fields, for the student to review, and whether it takes photos now. */
export type PublicStudent = IdCardData & {
  /** False while the registrar has closed photo uploads (e.g. while cards are printed) or outside the collection dates. */
  uploads_open: boolean;
  /** The collection period, when the registrar set one (ISO). `uploads_closes_at` is the instant uploads close. */
  uploads_opens_at: string | null;
  uploads_closes_at: string | null;
  /** When this student may change their photo again (24 hours after the last upload); null when they may now. */
  next_upload_at: string | null;
};

/** Sent again with every portal request; the server keeps no session. */
export type PortalCredentials = { student_code: string; password: string };

/** Read per request, so messages follow the language the student picked. */
const portal = () => ({ skipAuthRedirect: true, headers: publicLangHeaders() }) as const;

export const publicPhotoApi = {
  login: (credentials: PortalCredentials) =>
    api.post<{ data: PublicStudent }>("/public/id-photo/login", credentials, portal()).then((r) => r.data),

  upload: (credentials: PortalCredentials, photo: File) => {
    const body = new FormData();
    body.append("student_code", credentials.student_code);
    body.append("password", credentials.password);
    body.append("photo", photo);
    // 90 s, not the usual 20 s: a slow phone connection, and the server may wait for another
    // upload of the same student to finish first (StudentPhotos::store waits up to 20 s).
    return api.post<{ data: PublicStudent }>("/public/id-photo/upload", body, { ...portal(), timeoutMs: 90_000 }).then((r) => r.data);
  },

  /** The student's photo as a data URL, so the card can be saved as an image. */
  photoDataUrl: (credentials: PortalCredentials) =>
    api.post<{ data: string }>("/public/id-photo/photo", credentials, portal()).then((r) => r.data),
};

/** What a scanned ID card QR code opens: the card, by the signed token in the link. */
/** What a scanned QR code returns: the card while the student is active, otherwise only "expired". */
/** A scanned card's details: everything printed except the QR link (PublicCardController). */
export type ScannedCard = Omit<IdCardData, "qr_value">;

export type CardScanResult = { status: "active"; card: ScannedCard } | { status: "expired"; student_code: string };

export const publicCardApi = {
  get: (token: string) => api.get<{ data: CardScanResult }>(`/public/id-card/${encodeURIComponent(token)}`, portal()).then((r) => r.data),
};

/**
 * The portal sign-in, kept for this browser tab only, so a student who signs in on /login lands on
 * /id-photo already signed in and stays signed in on refresh.
 */
const PORTAL_KEY = "id-portal";
export const portalSession = {
  save: (credentials: PortalCredentials) => sessionStorage.setItem(PORTAL_KEY, JSON.stringify(credentials)),
  load: (): PortalCredentials | null => {
    try {
      const value = JSON.parse(sessionStorage.getItem(PORTAL_KEY) ?? "null");
      return value && typeof value.student_code === "string" && typeof value.password === "string" ? value : null;
    } catch {
      return null;
    }
  },
  clear: () => sessionStorage.removeItem(PORTAL_KEY),
};

/** Path of the public upload page; share it with SharePublicLink. */
export const PUBLIC_PHOTO_PATH = "/id-photo";

