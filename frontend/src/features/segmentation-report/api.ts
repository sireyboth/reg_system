import { api } from "@/lib/api";
import { downloadFile } from "@/features/students/api";

/** batches: "all" or ids such as "3,4"; left out = the newest batch. total_only: "1" = only the All campuses sheet. */
export type SegmentationFilters = { batches?: string; campus_id?: string; total_only?: string };

export type SegmentRow = { label: string; label_kh: string | null; total: number; female: number };

/** A grade or scholarship line; `per_batch` follows the page's batches (empty for one batch). */
export type CountRow = { label: string; per_batch: number[]; total: number; female: number };

export type SegmentationPage = {
  campus_label: string;
  total: number;
  female: number;
  /** Only when more than one batch is chosen. */
  batches: SegmentRow[];
  provinces: SegmentRow[];
  grades: CountRow[];
  scholarship_types: CountRow[];
  scholarship_discounts: CountRow[];
  /** Students of each scholarship group (rows) by discount offered (columns). */
  scholarship_matrix: { columns: string[]; rows: { label: string; cells: number[]; total: number }[]; totals: number[] };
  school_count: number;
  /** The high schools of each province's students, biggest province and biggest school first. */
  school_groups: (SegmentRow & { schools: SegmentRow[] })[];
};

/** GET /reports/segmentation. */
export type Segmentation = {
  batch_ids: number[];
  batch_label: string | null;
  batches: { id: number; label: string }[];
  campuses: { id: number; label: string }[];
  reported_at: string;
  /** One per campus, then all campuses together; only one when there is one campus. */
  sheets: SegmentationPage[];
};

export const segmentationApi = {
  get: (filters: SegmentationFilters, signal?: AbortSignal) => api.get<Segmentation>("/reports/segmentation", { query: filters, signal }),
  export: (filters: SegmentationFilters) => downloadFile("/reports/segmentation/export", filters, "segmentation.xlsx"),
};
