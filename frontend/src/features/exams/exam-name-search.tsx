"use client";

import { useId, useState, type FormEvent } from "react";
import { ArrowRight, ChevronRight, CircleExclamationPoint, Icon, Search, User } from "@/components/icons";
import { firstErrorMessage, usePublicLang } from "@/components/public";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { publicExamApi, type PublicNameMatch } from "./api";

/**
 * "Forgot your ID? Search by name" on the public exam page. The server returns a short list of matching
 * students with a masked ID ("••••909"); the student taps their own row, and `onPick` opens the timetable
 * with that row's key. Looks like StudentIdSearchForm so the two modes feel like one form.
 */
export function ExamNameSearch({ periodCode, onPick }: { periodCode?: string; onPick: (match: PublicNameMatch) => Promise<void> }) {
  const id = useId();
  const { t } = usePublicLang();
  const [name, setName] = useState("");
  const [matches, setMatches] = useState<PublicNameMatch[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = searching || opening !== null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const value = name.trim();
    if (busy || !value) return;
    setSearching(true);
    setError(null);
    setMatches(null);
    try {
      setMatches(await publicExamApi.searchName(value, periodCode));
    } catch (err) {
      setError(firstErrorMessage(err, t));
    } finally {
      setSearching(false);
    }
  }

  async function pick(match: PublicNameMatch) {
    if (busy) return;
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
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div>
          <label htmlFor={id} className="mb-2 block text-sm font-semibold">
            {t("Your full name", "ឈ្មោះពេញរបស់អ្នក")}
          </label>
          <div
            className={cn(
              "flex h-14 items-center gap-3 rounded-2xl border bg-surface px-4 transition-shadow focus-within:border-primary focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--primary)_16%,transparent)]",
              error ? "border-danger" : "border-border-strong",
            )}
          >
            <Icon icon={User} size={20} className="shrink-0 text-primary" />
            <input
              id={id}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder={t("e.g. Sok Dara or សុខ ដារា", "ឧ. សុខ ដារា ឬ Sok Dara")}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              maxLength={80}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${id}-error` : undefined}
              className="h-full min-w-0 flex-1 bg-transparent text-lg font-semibold outline-none placeholder:text-base placeholder:font-normal placeholder:text-fg-subtle"
            />
          </div>
          {error && (
            <p id={`${id}-error`} role="alert" className="mt-2.5 flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2.5 text-sm text-danger-soft-fg">
              <Icon icon={CircleExclamationPoint} size={16} className="mt-0.5 shrink-0" />
              {error}
            </p>
          )}
        </div>

        <Button
          type="submit"
          fullWidth
          size="lg"
          rightIcon={ArrowRight}
          iconMotion="nudge"
          loading={searching}
          loadingText={t("Searching…", "កំពុងស្វែងរក…")}
          disabled={!name.trim() || opening !== null}
          className="exam-active h-12 rounded-2xl border-0 text-base font-semibold hover:opacity-95 disabled:opacity-50 disabled:shadow-none"
        >
          {t("Search my name", "ស្វែងរកឈ្មោះ")}
        </Button>
      </form>

      {matches && matches.length > 0 && (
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
                  disabled={busy}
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
          <p className="flex items-start gap-1.5 text-xs text-fg-muted">
            <Icon icon={Search} size={14} className="mt-0.5 shrink-0" />
            {t(
              "Only the last digits of each ID are shown. Not on the list? Check the spelling or search by student ID.",
              "បង្ហាញតែលេខចុងក្រោយនៃអត្តលេខប៉ុណ្ណោះ។ មិនមានក្នុងបញ្ជី? សូមពិនិត្យអក្ខរាវិរុទ្ធ ឬស្វែងរកតាមអត្តលេខ។",
            )}
          </p>
        </div>
      )}
    </div>
  );
}
