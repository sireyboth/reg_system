"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CircleExclamationPoint, IdCard, Icon } from "@/components/icons";
import { Button } from "@/components/ui";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { usePublicLang } from "./public-language";

type Props = {
  /**
   * Called with the trimmed ID. Throw (e.g. let the ApiError through) to show the error under the
   * field; the first Laravel validation message is shown when there is one.
   */
  onSearch: (studentCode: string) => Promise<void>;
  submitLabel?: string;
  label?: string;
  placeholder?: string;
  /** Extra text under the button, e.g. where to find the student ID. */
  hint?: ReactNode;
  /** Starting value, e.g. the ID from a ?id= link. */
  defaultValue?: string;
  /** Search `defaultValue` straight away, so a shared ?id= link opens on the result. */
  autoSubmit?: boolean;
};

/**
 * "Type your student ID" block used by every public student page (ID photo upload, exam schedule, …).
 * Large touch-friendly field and gradient button; handles its own busy and error state, so pages only
 * supply what to do with the ID. Place it inside a PublicCard.
 */
export function StudentIdSearchForm({
  onSearch,
  submitLabel,
  label,
  placeholder,
  hint,
  defaultValue = "",
  autoSubmit = false,
}: Props) {
  const id = useId();
  const { t } = usePublicLang();
  const [code, setCode] = useState(defaultValue);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const autoRan = useRef(false);

  const search = async (raw: string) => {
    const value = raw.trim();
    if (busy || !value) return;
    setBusy(true);
    setError(null);
    try {
      await onSearch(value);
    } catch (err) {
      setError(firstErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!autoSubmit || autoRan.current || !defaultValue.trim()) return;
    autoRan.current = true;
    void search(defaultValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once, on the first render only
  }, []);

  function submit(e: FormEvent) {
    e.preventDefault();
    void search(code);
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div>
        <label htmlFor={id} className="mb-2 block text-sm font-semibold">
          {label ?? t("Student ID", "អត្តលេខនិស្សិត")}
        </label>
        <div
          className={cn(
            "flex h-14 items-center gap-3 rounded-2xl border bg-surface px-4 transition-shadow focus-within:border-primary focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--primary)_16%,transparent)]",
            error ? "border-danger" : "border-border-strong",
          )}
        >
          <Icon icon={IdCard} size={20} className="shrink-0 text-primary" />
          <input
            id={id}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              if (error) setError(null);
            }}
            placeholder={placeholder ?? t("e.g. 0015764", "ឧ. 0015764")}
            autoFocus
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            className="h-full min-w-0 flex-1 bg-transparent font-mono text-lg font-semibold tracking-wider outline-none placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:tracking-normal placeholder:text-fg-subtle"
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
        loading={busy}
        loadingText={t("Searching…", "កំពុងស្វែងរក…")}
        disabled={!code.trim()}
        className="exam-active h-12 rounded-2xl border-0 text-base font-semibold hover:opacity-95 disabled:opacity-50 disabled:shadow-none"
      >
        {submitLabel ?? t("Find my record", "ស្វែងរក")}
      </Button>
      {hint && <p className="text-center text-sm text-fg-muted">{hint}</p>}
    </form>
  );
}

/** The first Laravel validation message if there is one, otherwise the general error message. */
export function firstErrorMessage(err: unknown): string {
  const first = err instanceof ApiError ? Object.values(err.errors ?? {})[0]?.[0] : undefined;
  return first ?? getErrorMessage(err);
}
