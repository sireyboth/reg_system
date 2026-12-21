"use client";

import { useState } from "react";
import { ChevronRight, CircleExclamationPoint, Icon, Search, User } from "@/components/icons";
import { firstErrorMessage, usePublicLang } from "@/components/public";
import { cn } from "@/lib/cn";
import type { PublicNameMatch } from "./api";

/**
 * Students found by name on the public exam page (the search box takes an ID or a name). Each row shows
 * a masked ID ("••••909"); the student taps their own row and `onPick` opens the timetable with its key.
 */
export function NameMatches({ matches, onPick }: { matches: PublicNameMatch[]; onPick: (match: PublicNameMatch) => Promise<void> }) {
  const { t } = usePublicLang();
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pick(match: PublicNameMatch) {
    if (opening) return;
    setOpening(match.key);
    setError(null);
    try {
      await onPick(match);
    } catch (err) {
      setError(firstErrorMessage(err, t));
      setOpening(null);
    }
  }

  return (
    <div className="space-y-2" aria-live="polite">
      <p className="text-sm font-semibold">
        {matches.length === 1 ? t("Is this you?", "តើនេះជាអ្នកមែនទេ?") : t("Tap your name", "ចុចលើឈ្មោះរបស់អ្នក")}
      </p>
      <ul className="space-y-2">
        {matches.map((m) => (
          <li key={m.key}>
            <button
              type="button"
              onClick={() => void pick(m)}
              disabled={opening !== null}
              className={cn(
                "flex w-full items-center gap-3 rounded-2xl border border-border bg-surface p-3.5 text-left transition-colors hover:border-primary hover:bg-primary-soft/40 disabled:cursor-default",
                opening === m.key ? "border-primary bg-primary-soft/40" : opening && "opacity-50",
              )}
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary">
                <Icon icon={User} size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{m.full_name}</span>
                <span className="block truncate text-xs text-fg-muted">
                  <span className="font-mono tracking-wider">{m.masked_code}</span>
                  {[m.major, m.batch].filter(Boolean).map((v) => ` · ${v}`).join("")}
                </span>
              </span>
              {opening === m.key ? (
                <span className="text-xs text-fg-muted">{t("Opening…", "កំពុងបើក…")}</span>
              ) : (
                <Icon icon={ChevronRight} size={18} className="shrink-0 text-fg-subtle" />
              )}
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-sm text-danger-soft-fg">
          <Icon icon={CircleExclamationPoint} size={16} className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
      <p className="flex items-start gap-1.5 text-xs text-fg-muted">
        <Icon icon={Search} size={14} className="mt-0.5 shrink-0" />
        {t(
          "Only the last digits of each ID are shown. Not on the list? Check the spelling, or type your student ID.",
          "បង្ហាញតែលេខចុងក្រោយនៃអត្តលេខប៉ុណ្ណោះ។ មិនមានក្នុងបញ្ជី? សូមពិនិត្យអក្ខរាវិរុទ្ធ ឬវាយអត្តលេខនិស្សិត។",
        )}
      </p>
    </div>
  );
}
