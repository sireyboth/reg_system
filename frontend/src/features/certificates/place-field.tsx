"use client";

import { useMemo } from "react";
import { Combobox, Input } from "@/components/ui";
import type { Lookups } from "@/features/students/api";

/** The dropdown value for "Other · ផ្សេងៗ" (places outside Cambodia). */
export const OTHER = "other";

type Props = {
  /** "place_of_birth" or "current_address": the prefix of the four form keys below. */
  name: "place_of_birth" | "current_address";
  label: React.ReactNode;
  provinces: Lookups["provinces"] | undefined;
  /** "" (not chosen), a province id, or OTHER. */
  choice: string;
  otherEn: string;
  otherKh: string;
  onChoice: (value: string) => void;
  onOtherEn: (value: string) => void;
  onOtherKh: (value: string) => void;
  /** The old typed text of a record that has not been moved to a province yet. */
  was: string | null;
  missing: boolean;
  errors: Record<string, string>;
};

/**
 * ONE searchable dropdown (English or Khmer) with the result shown read-only under it. The printed text comes from
 * the server (`display_en` / `display_kh`): the "Province" and ខេត្ត / រាជធានី prefixes are never built here.
 * "Other" shows two inputs whose text is printed exactly as typed.
 */
export function PlaceField({ name, label, provinces, choice, otherEn, otherKh, onChoice, onOtherEn, onOtherKh, was, missing, errors }: Props) {
  const options = useMemo(
    () => [
      ...(provinces ?? []).map((p) => ({ value: String(p.id), label: `${p.display_en} · ${p.display_kh ?? ""}`.replace(/ · $/, "") })),
      { value: OTHER, label: "Other · ផ្សេងៗ" },
    ],
    [provinces],
  );
  const picked = provinces?.find((p) => String(p.id) === choice);
  const error = errors[`${name}_province_id`] || errors[name];

  return (
    <div className="flex flex-col gap-2">
      <Combobox
        id={`f-${name}`}
        label={label}
        options={options}
        value={choice}
        onValueChange={onChoice}
        placeholder="Search province · ស្វែងរកខេត្ត"
        emptyText="No province matches"
        className={missing ? "border-warning hover:border-warning" : undefined}
        error={error}
      />
      {picked && (
        <p className="rounded-lg bg-surface-muted px-3 py-2 text-sm">
          <span className="font-medium">{picked.display_en}</span>
          <span className="text-fg-muted"> · </span>
          <span className="font-medium">{picked.display_kh ?? "—"}</span>
        </p>
      )}
      {choice === OTHER && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Input id={`f-${name}_other_en`} label="English (as printed)" value={otherEn} onChange={(e) => onOtherEn(e.target.value)} error={errors[`${name}_other_en`]} />
          <Input id={`f-${name}_other_kh`} label="ខ្មែរ · Khmer (as printed)" value={otherKh} onChange={(e) => onOtherKh(e.target.value)} error={errors[`${name}_other_kh`]} />
        </div>
      )}
      {!choice && was && (
        <p className="text-xs text-warning">
          Was: <span className="font-medium">{was}</span>. Choose the right province, or Other for a place outside Cambodia.
        </p>
      )}
    </div>
  );
}
