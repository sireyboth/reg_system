import { api } from "@/lib/api";
import { downloadFile } from "@/features/students/api";

export type SegmentationFilters = { batch_id?: string; campus_id?: string };

export type SegmentRow = { label: string; label_kh: string | null; total: number; female: number };

export type SegmentationPage = {
  campus_label: string;
  total: number;
  female: number;
  provinces: SegmentRow[];
  school_count: number;
  schools: SegmentRow[];
};

/** GET /reports/segmentation. */
export type Segmentation = {
  batch_id: number | null;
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
