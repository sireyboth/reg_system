"use client";

import { ArrowRight, FileText } from "@/components/icons";
import { Badge, Card } from "@/components/ui";
import { formatDate } from "@/features/students/shared";
import { LetterStatusBadge } from "@/features/letters/shared";
import type { LetterStatus } from "@/features/letters/api";
import type { IssuedOneTime } from "./api";

/**
 * Compact badges for the Certificates list: only what is issued ("FND 0345/26"), nothing for what is not.
 * Issued = In progress, Done, Reissue pending or Replaced (the server decides, see OneTimeDocuments).
 */
export function OneTimeBadges({ issued }: { issued: IssuedOneTime[] }) {
  const shown = issued.filter((d) => d.issued && d.letter);
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {shown.map((d) => (
        <span key={d.type} title={`${d.name} Nº ${d.letter!.reference}`}>
          <Badge tone={d.letter!.status === "done" ? "success" : "warning"}>
            <span className="font-semibold">{d.short}</span> <span className="font-mono">{d.letter!.reference}</span>
          </Badge>
        </span>
      ))}
    </div>
  );
}

/** The record page's card: each one-time document already issued, with its number, date, status and reissue chain. */
export function IssuedOneTimeCard({ issued }: { issued: IssuedOneTime[] }) {
  const shown = issued.filter((d) => d.issued);
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <FileText className="size-4 text-fg-muted" aria-hidden="true" /> Issued one-time documents
        </span>
      }
      description="Each of these is issued only once per student. A lost or wrong one is reissued with approval."
    >
      {shown.length === 0 ? (
        <p className="text-sm text-fg-muted">None issued yet.</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {shown.map((d) => (
            <li key={d.type} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5 py-2.5 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="font-medium">{d.name}</p>
                {d.chain.length > 1 && (
                  <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-fg-muted">
                    Reissued:
                    {d.chain.map((l, i) => (
                      <span key={l.id} className="inline-flex items-center gap-1">
                        {i > 0 && <ArrowRight className="size-3" aria-label="replaced by" />}
                        <span className={i < d.chain.length - 1 ? "font-mono line-through" : "font-mono font-medium text-fg"}>{l.reference}</span>
                      </span>
                    ))}
                  </p>
                )}
              </div>
              {d.letter && (
                <div className="flex items-center gap-3">
                  <span className="font-mono font-semibold">Nº {d.letter.reference}</span>
                  <span className="text-fg-muted">{formatDate(d.letter.issue_date) || "—"}</span>
                  <LetterStatusBadge status={d.letter.status as LetterStatus} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
