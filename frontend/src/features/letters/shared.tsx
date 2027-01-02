"use client";

import { Badge, type BadgeTone } from "@/components/ui";
import type { Lookups } from "@/features/students/api";
import type { Letter, LetterStatus } from "./api";

export const STATUS_LABEL: Record<LetterStatus, string> = {
  in_progress: "In progress",
  done: "Done",
  cancelled: "Cancelled",
  reissue_pending: "Reissue pending",
  replaced: "Replaced",
};
const STATUS_TONE: Record<LetterStatus, BadgeTone> = { in_progress: "warning", done: "success", cancelled: "danger", reissue_pending: "info", replaced: "neutral" };

export const REISSUE_REASONS = [
  { value: "lost", label: "Lost" },
  { value: "damaged", label: "Damaged" },
  { value: "mistake", label: "Mistake on document" },
];

/**
 * Letter types printed from the student's details: the take-number form asks for the certificate fields
 * (a Copy of one of these too). Same list as config students.letters.certificate_types in the backend,
 * which enforces it.
 */
export const CERTIFICATE_TYPES = ["transcript", "status_certification", "foundation", "pro_certificate_aa", "pro_certificate_ba", "original_certificate"];

export function isCertificateLetter(type: string, copyOf: string): boolean {
  return type === COPY_TYPE ? CERTIFICATE_TYPES.includes(copyOf) : CERTIFICATE_TYPES.includes(type);
}

export const LANGUAGES = [
  { value: "english", label: "English" },
  { value: "khmer", label: "Khmer" },
];

export function LetterStatusBadge({ status }: { status: LetterStatus }) {
  return (
    <Badge tone={STATUS_TONE[status]} dot>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

/** "Copy of Transcript" for a copy, else the type's name. */
export function letterTypeLabel(letter: Letter): string {
  const name = letter.letter_type_name?.en ?? letter.letter_type ?? "—";
  return letter.copy_of_name ? `${name} of ${letter.copy_of_name.en}` : name;
}

export function letterTypeOptions(lookups: Lookups | undefined) {
  return (lookups?.options.letter_type ?? []).map((o) => ({ value: o.code, label: o.name_kh && o.name_kh !== o.name_en ? `${o.name_en} · ${o.name_kh}` : o.name_en }));
}

/** A document the system can print. `path` is its print page: /letters/{id}/{path}. */
export type PrintableDocument = { path: "transcript" | "status-certification" | "provisional"; label: string };

const PRINTABLE_TYPES: Record<string, PrintableDocument> = {
  transcript: { path: "transcript", label: "transcript" },
  status_certification: { path: "status-certification", label: "status certification" },
  pro_certificate_aa: { path: "provisional", label: "provisional certificate" },
  pro_certificate_ba: { path: "provisional", label: "provisional certificate" },
};

/** What can be previewed and printed for this letter, or null: it needs a certificate record and must not be cancelled. */
export function printableDocument(letter: Letter): PrintableDocument | null {
  if (!letter.certificate_record_id || letter.status === "cancelled") return null;
  return PRINTABLE_TYPES[letter.letter_type ?? ""] ?? null;
}

export function openPrintPage(letterId: number, document: PrintableDocument) {
  window.open(`/letters/${letterId}/${document.path}`, "_blank", "noopener");
}

/** letter_type code of "Copy" (config students.letters.copy_type). */
export const COPY_TYPE = "copy";

/**
 * Campuses a letter can be taken for: only the registered ones (they have a code: TK, SMC, TKH), shown by code.
 * Campuses the Excel import created from the old sheets have no code and are left out.
 */
export function letterCampusOptions(lookups: Lookups | undefined) {
  return (lookups?.campuses ?? []).filter((c) => c.code).map((c) => ({ value: String(c.id), label: c.code as string }));
}
