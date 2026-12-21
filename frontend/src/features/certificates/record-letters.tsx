"use client";

import { FileText } from "@/components/icons";
import { Badge, Card, EmptyState } from "@/components/ui";
import { formatDate } from "@/features/students/shared";
import { LetterStatusBadge } from "@/features/letters/shared";
import type { LetterStatus } from "@/features/letters/api";
import type { RecordLetter } from "./api";

/** The outgoing letters numbered for this record (read-only; letters are taken in Outgoing Letters). */
export function RecordLetters({ letters, types }: { letters: RecordLetter[]; types: Record<string, string> }) {
  const name = (l: RecordLetter) => {
    const base = types[l.letter_type ?? ""] ?? l.letter_type ?? "—";
    return l.copy_of_type ? `${base} of ${types[l.copy_of_type] ?? l.copy_of_type}` : base;
  };
  return (
    <Card title={<span className="flex items-center gap-2"><FileText className="size-4 text-fg-muted" aria-hidden="true" /> Letters</span>} description="Numbers taken for this record in Outgoing Letters.">
      {letters.length === 0 ? (
        <EmptyState icon={FileText} title="No letters yet" description="Take a number in Outgoing Letters by typing this student's ID." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-fg-muted">
              <tr>
                <th className="pb-2 pr-4 font-medium">Number</th>
                <th className="pb-2 pr-4 font-medium">Type</th>
                <th className="pb-2 pr-4 font-medium">Status</th>
                <th className="pb-2 font-medium">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {letters.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 pr-4 font-mono font-medium">{l.reference}</td>
                  <td className="py-2 pr-4">{name(l)}</td>
                  <td className="py-2 pr-4">
                    <LetterStatusBadge status={l.status as LetterStatus} />
                  </td>
                  <td className="py-2">{formatDate(l.issue_date) || <Badge>—</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
