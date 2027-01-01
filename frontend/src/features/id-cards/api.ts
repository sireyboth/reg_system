import { publicLangHeaders } from "@/components/public/public-language";
import { api } from "@/lib/api";
import { appConfig } from "@/config/app";
import { downloadFile, type Lookup, type Paginated } from "@/features/students/api";

/** The student's program, which also decides the card artwork (backend CardProgram): any degree that is not Master or PhD is "bachelor". */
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
  /** Staff screens only (left out on public pages): until when an admin's special upload pass runs (ISO), or null. */
  upload_pass_until?: string | null;
  /** Staff screens only: ID card portal sign-ins used out of the limit (3); at the limit the student cannot sign in until `resets_at` (ISO, 12 hours after the last sign-in). */
  portal_sign_ins?: { used: number; limit: number; resets_at: string | null };
  /** Staff screens only: when the card was printed / exported as PDF (ISO); either one locks it until allowed again. */
  printed_at?: string | null;
  exported_at?: string | null;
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
  /** "1" downloaded from the portal, "0" not yet. */
  card_downloaded?: string;
  /** "1" used up their portal sign-ins, "0" can still sign in. */
  sign_in_blocked?: string;
  program?: CardDesign;
  /** "none" (not printed or exported yet), "printed" or "exported". */
  output?: string;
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

/** Totals at the top of the ID cards page (backend IdCardController::stats), counted per registration. */
export type IdCardStats = {
  /** Cards of each program; the other totals follow the chosen program. */
  programs: Record<CardDesign, number>;
  total: number;
  /** Has a photo / has none yet. */
  uploaded: number;
  not_uploaded: number;
  /** Studying this semester / every other card, which scans as expired. */
  valid: number;
  expired: number;
  /** Used up their portal sign-ins: cannot sign in until 12 hours after the last sign-in, or until staff allow it. */
  sign_in_blocked: number;
  /** Downloaded their card with the QR code from the portal (a new photo clears it). */
  card_downloaded: number;
  /** Printed / exported as PDF, and not allowed again since. */
  printed: number;
  exported: number;
};

/** What was done with a card (backend CardOutput). */
export type CardOutputAction = "printed" | "exported";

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

  stats: (program?: CardDesign, signal?: AbortSignal) => api.get<{ data: IdCardStats }>("/id-cards/stats", { query: { program }, signal }).then((r) => r.data),

  settings: (signal?: AbortSignal) => api.get<{ data: IdCardSettings }>("/id-cards/settings", { signal }).then((r) => r.data),

  updateSettings: (settings: Pick<IdCardSettings, "student_uploads_open" | "opens_at" | "closes_at">) =>
    api.put<{ data: IdCardSettings }>("/id-cards/settings", settings).then((r) => r.data),

  /** Gives a student a special upload pass until `until` (ISO), or cancels it with null. */
  setUploadPass: (studentId: number, until: string | null) =>
    api.put<{ data: IdCardData }>(`/id-cards/${studentId}/upload-pass`, { until }).then((r) => r.data),

  /** Lets a student who used up their portal sign-ins sign in again. */
  resetSignIns: (studentId: number) => api.post<{ data: IdCardData }>(`/id-cards/${studentId}/portal-sign-ins/reset`).then((r) => r.data),

  /** The same for every blocked student among these. */
  resetManySignIns: (ids: number[]) => api.post<{ data: { count: number } }>("/id-cards/portal-sign-ins/reset", { ids }).then((r) => r.data),

  /** These cards as they are now: rows ticked a while ago may have been printed by someone else since. */
  byIds: async (ids: number[]): Promise<IdCardData[]> => {
    const cards = new Map<number, IdCardData>();
    // 100 at a time, so the web address does not get too long.
    for (let i = 0; i < ids.length; i += 100) {
      const page = await api.get<Paginated<IdCardData>>("/id-cards", { query: { "ids[]": ids.slice(i, i + 100), per_page: 100 } });
      for (const card of page.data) cards.set(card.id, card);
    }
    return ids.flatMap((id) => cards.get(id) ?? []);
  },

  /** Records that these cards were printed or exported; they are locked until allowed again. */
  markOutput: (action: CardOutputAction, ids: number[]) =>
    api.post<{ data: { count: number } }>("/id-cards/output", { action, ids }).then((r) => r.data),

  /** Lets cards be printed and exported again. */
  allowOutputAgain: (ids: number[]) => api.post<{ data: { count: number } }>("/id-cards/output/allow-again", { ids }).then((r) => r.data),

  uploadPhoto: (studentId: number, file: File) => {
    const body = new FormData();
    body.append("photo", file);
    return api.post<{ data: IdCardData }>(`/id-cards/${studentId}/photo`, body).then((r) => r.data);
  },
};

// ---- Student ID card portal (student ID + shared password, no accounts) ----------------------

/** The portal gets exactly the card fields, for the student to review, and whether it takes photos now. */
export type PublicStudent = IdCardData & {
  /** True while an admin's special pass lets this student upload one photo outside the normal rules. */
  special_upload: boolean;
  /**
   * Only students who study this semester (valid card: Active, Re-enrolled, Unpaid...) may upload a photo;
   * Retake Subject, Add Subject, Other, dropped out... may not.
   */
  can_upload_photo: boolean;
  /** False while the registrar has closed photo uploads (e.g. while cards are printed) or outside the collection dates. */
  uploads_open: boolean;
  /** The collection period, when the registrar set one (ISO). `uploads_closes_at` is the instant uploads close. */
  uploads_opens_at: string | null;
  uploads_closes_at: string | null;
  /** When this student may change their photo again (24 hours after the last upload); null when they may now. */
  next_upload_at: string | null;
  /** True once the card with this photo was downloaded: one download per photo, a new photo allows another. */
  card_downloaded: boolean;
};

/**
 * Sent again with every portal request. `session` is the key the sign-in returned: with it, re-opening the
 * page continues the session instead of counting as another sign-in (each ID may sign in 3 times).
 */
export type PortalCredentials = { student_code: string; password: string; session?: string };

/** A portal sign-in: the card, and the credentials (with the session key) for the next requests. */
export type PortalSession = { student: PublicStudent; credentials: PortalCredentials };

/** Read per request, so messages follow the language the student picked. */
const portal = () => ({ skipAuthRedirect: true, headers: publicLangHeaders() }) as const;

export const publicPhotoApi = {
  /** Checks the ID and password to open /home: does not count as a sign-in, gives only the campus code. */
  check: (credentials: PortalCredentials) =>
    api
      .post<{ data: { campus: string | null } }>("/public/id-photo/check", { student_code: credentials.student_code, password: credentials.password }, portal())
      .then((r) => r.data),
  login: (credentials: PortalCredentials): Promise<PortalSession> =>
    api
      .post<{ data: PublicStudent; session: string }>("/public/id-photo/login", credentials, portal())
      .then((r) => ({ student: r.data, credentials: { ...credentials, session: r.session } })),

  upload: (credentials: PortalCredentials, photo: File) => {
    const body = new FormData();
    body.append("student_code", credentials.student_code);
    body.append("password", credentials.password);
    if (credentials.session) body.append("session", credentials.session);
    body.append("photo", photo);
    // 90 s, not the usual 20 s: a slow phone connection, and the server may wait for another
    // upload of the same student to finish first (StudentPhotos::store waits up to 20 s).
    return api.post<{ data: PublicStudent }>("/public/id-photo/upload", body, { ...portal(), timeoutMs: 90_000 }).then((r) => r.data);
  },

  /** Records that the card was saved (after the save, so a closed share sheet does not count). 409 when it already was. */
  markDownloaded: (credentials: PortalCredentials) =>
    api.post<{ data: PublicStudent }>("/public/id-photo/downloaded", credentials, portal()).then((r) => r.data),

  /** The student's photo as a data URL, so the card can be saved as an image. Refused once the card was downloaded. */
  photoDataUrl: (credentials: PortalCredentials) =>
    api.post<{ data: string }>("/public/id-photo/photo", credentials, portal()).then((r) => r.data),
};

/** What a scanned ID card QR code opens: the card, by the signed token in the link. */
/** What a scanned QR code returns: the card while the student is active, otherwise only "expired". */
/** A scanned card's details: everything printed except the QR link (PublicCardController). */
export type ScannedCard = Omit<IdCardData, "qr_value" | "upload_pass_until" | "printed_at" | "exported_at">;

export type CardScanResult = { status: "active"; card: ScannedCard } | { status: "expired"; student_code: string };

export const publicCardApi = {
  get: (token: string) => api.get<{ data: CardScanResult }>(`/public/id-card/${encodeURIComponent(token)}`, portal()).then((r) => r.data),
};

/**
 * The ID card sign-in, kept on this phone until Sign out, the same as /home (student-pass.ts): kept for the tab only, a student
 * who came back found /home open but the card asking again (registrar, 2027-01-01). Its session key goes on too, so coming
 * back does not use up one of the 3 sign-ins. Anyone holding the phone can open the card: on a shared phone, sign out.
 */
const PORTAL_KEY = "id-portal";
export const portalSession = {
  save: (credentials: PortalCredentials) => localStorage.setItem(PORTAL_KEY, JSON.stringify(credentials)),
  load: (): PortalCredentials | null => {
    try {
      const value = JSON.parse(localStorage.getItem(PORTAL_KEY) ?? "null");
      return value && typeof value.student_code === "string" && typeof value.password === "string"
        ? { student_code: value.student_code, password: value.password, session: typeof value.session === "string" ? value.session : undefined }
        : null;
    } catch {
      return null;
    }
  },
  clear: () => localStorage.removeItem(PORTAL_KEY),
};

/** Path of the public upload page; share it with SharePublicLink. */
export const PUBLIC_PHOTO_PATH = "/id-photo";

