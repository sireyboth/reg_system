"use client";

import { Badge } from "@/components/ui";
import { formatDate, lookupLabel } from "./shared";
import type { StudentDetail } from "./api";

/**
 * The details printed on certificates and transcripts. The student record is the only place they are typed;
 * the Outgoing Letters form only shows them. Keep REQUIRED in step with LetterSnapshot::REQUIRED in the backend,
 * which is what actually stops a number being taken.
 */

export type CertificateSection = "name" | "birth" | "address" | "study";

export const SECTION_ID: Record<CertificateSection, string> = {
  name: "sec-cert-name",
  birth: "sec-cert-birth",
  address: "sec-cert-address",
  study: "sec-cert-study",
};

export type CertificateRow = {
  key: string;
  label: string;
  /** Id of the matching input on the student form (what "Edit student" scrolls to). */
  inputId: string;
  section: CertificateSection;
  value: (s: StudentDetail) => string;
};

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** The 14 fields a certificate needs. */
export const REQUIRED_ROWS: CertificateRow[] = [
  // The old single-column surname / given name still count until staff retype them (same as the backend snapshot).
  { key: "en_surname", label: "Surname", inputId: "f-en_surname", section: "name", value: (s) => text(s.en_surname) || text(s.surname) },
  { key: "kh_surname", label: "នាមត្រកូល", inputId: "f-kh_surname", section: "name", value: (s) => text(s.kh_surname) },
  { key: "en_given_name", label: "Given name", inputId: "f-en_given_name", section: "name", value: (s) => text(s.en_given_name) || text(s.given_name) },
  { key: "kh_given_name", label: "នាមខ្លួន", inputId: "f-kh_given_name", section: "name", value: (s) => text(s.kh_given_name) },
  { key: "date_of_birth", label: "Date of birth", inputId: "f-date_of_birth", section: "birth", value: (s) => text(s.date_of_birth) },
  { key: "gender", label: "Sex", inputId: "f-gender", section: "birth", value: (s) => text(s.gender) },
  { key: "nationality", label: "Nationality", inputId: "f-nationality", section: "birth", value: (s) => text(s.nationality) },
  { key: "place_of_birth_en", label: "Place of birth", inputId: "f-place_of_birth_en", section: "birth", value: (s) => text(s.place_of_birth_en) },
  { key: "current_address_en", label: "Current address", inputId: "f-current_address_en", section: "address", value: (s) => text(s.current_address_en) },
  { key: "batch", label: "Batch", inputId: "f-batch_id", section: "study", value: (s) => text(s.batch?.code ?? s.batch?.name_en) },
  { key: "major", label: "Major", inputId: "f-major_id", section: "study", value: (s) => text(s.major?.name_en) },
  { key: "degree", label: "Degree", inputId: "f-degree_type_id", section: "study", value: (s) => text(s.degree_type?.name_en) },
  { key: "academic_year", label: "Academic year", inputId: "f-academic_year", section: "study", value: (s) => text(s.academic_year) },
  { key: "student_code", label: "Student ID", inputId: "f-student_code", section: "study", value: (s) => text(s.student_code) },
];

export const CERTIFICATE_TOTAL = REQUIRED_ROWS.length;

/** The two Khmer fields that are shown but not required yet. */
export const OPTIONAL_KEYS = ["place_of_birth_kh", "current_address_kh"] as const;

/** Form input ids that carry the warning mark (the 14 required ones). */
export const REQUIRED_INPUT_IDS = new Set(REQUIRED_ROWS.map((r) => r.inputId));

export function certificateProgress(student: StudentDetail) {
  const missing = REQUIRED_ROWS.filter((r) => !r.value(student));
  return { done: CERTIFICATE_TOTAL - missing.length, total: CERTIFICATE_TOTAL, missing };
}

/** "Certificate fields: 9 of 14": warning while incomplete, success when complete. */
export function CertificateBadge({ done, total = CERTIFICATE_TOTAL, className }: { done: number; total?: number; className?: string }) {
  const complete = done >= total;
  return (
    <Badge tone={complete ? "success" : "warning"} dot className={className}>
      Certificate fields: {done} of {total}
    </Badge>
  );
}

/** Two-line "English | Khmer" rows for read-only views: label, English value, Khmer value. */
export type ReadRow = { label: string; en: string; km?: string; required: boolean; missing: boolean; inputId: string };

const SEX: Record<string, string> = { M: "Male · ប្រុស", F: "Female · ស្រី" };

/** All certificate fields as read-only rows, grouped like the form. Missing = required and empty. */
export function readGroups(s: StudentDetail): { section: CertificateSection; title: string; rows: ReadRow[] }[] {
  const required = (key: string) => REQUIRED_ROWS.find((r) => r.key === key)!;
  const row = (key: string, label: string, en: string, km?: string): ReadRow => {
    const req = REQUIRED_ROWS.find((r) => r.key === key);
    return { label, en, km, required: !!req, missing: !!req && !req.value(s), inputId: req?.inputId ?? `f-${key}` };
  };

  return [
    {
      section: "name",
      title: "Name",
      rows: [
        row("en_surname", "Surname", required("en_surname").value(s), text(s.kh_surname)),
        row("en_given_name", "Given name", required("en_given_name").value(s), text(s.kh_given_name)),
      ],
    },
    {
      section: "birth",
      title: "Birth and identity",
      rows: [
        row("date_of_birth", "Date of birth", s.date_of_birth ? `${formatDate(s.date_of_birth)} (${s.age} yrs)` : ""),
        row("gender", "Sex", SEX[s.gender] ?? text(s.gender)),
        row("nationality", "Nationality", text(s.nationality)),
        row("place_of_birth_en", "Place of birth", text(s.place_of_birth_en), text(s.place_of_birth_kh)),
      ],
    },
    {
      section: "address",
      title: "Current address",
      rows: [row("current_address_en", "Address", text(s.current_address_en), text(s.current_address_kh))],
    },
    {
      section: "study",
      title: "Study",
      rows: [
        row("student_code", "Student ID", text(s.student_code)),
        row("batch", "Batch", required("batch").value(s)),
        row("major", "Major", lookupLabel(s.major), text(s.major?.name_kh)),
        row("degree", "Degree", lookupLabel(s.degree_type), text(s.degree_type?.name_kh)),
        row("academic_year", "Academic year", text(s.academic_year)),
      ],
    },
  ];
}
