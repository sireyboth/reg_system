"use client";

import { useState, type FormEvent } from "react";
import { Lock, User } from "@/components/icons";
import { firstErrorMessage, GLASS_CARD, GLASS_INPUT, KbachBackdrop, OfficeContact, usePublicLang, LOGIN_BUTTON } from "@/components/public";
import { Button, Input, PasswordInput } from "@/components/ui";
import { cn } from "@/lib/cn";
import { publicAttendanceApi, type ScanResult } from "./api";
import type { Phone } from "./student-app";

/** First time on this phone. Checking in (`scan`) asks for the student ID only; the report card page also asks the password. */
export function PhoneSignIn({ title, submitLabel, scan, onSignedIn, onCheckedIn }: { title: string; submitLabel: string; scan?: { session: string; token: string }; onSignedIn: (phone: Phone) => void; onCheckedIn?: (result: ScanResult) => void }) {
  const { t } = usePublicLang();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await publicAttendanceApi.signIn(code.trim(), scan ? undefined : password, scan);
      if ("checked_in" in answer) onCheckedIn?.(answer.checked_in);
      else onSignedIn(answer);
    } catch (err) {
      setError(firstErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="public-no-footer flex min-h-[calc(100dvh-9rem)] flex-col justify-center">
      <KbachBackdrop />
      <div className={cn(GLASS_CARD, "exam-rise sm:p-8")}>
        <div className="mb-6 text-center">
          <span className="mx-auto mb-4 grid size-20 place-items-center rounded-full bg-white shadow-lg ring-1 ring-black/5">
            {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
            <img src="/logo_wu.webp" alt="Western University" className="h-14 w-auto" />
          </span>
          <h1 className="text-2xl font-bold leading-snug tracking-tight">{title}</h1>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Input id="att-code" label={t("Student ID", "អត្តលេខនិស្សិត")} leftIcon={User} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="username" inputMode="text" required className={GLASS_INPUT} />
          {!scan && <PasswordInput id="att-password" label={t("Password", "ពាក្យសម្ងាត់")} leftIcon={Lock} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required className={GLASS_INPUT} />}
          {error && (
            <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" fullWidth loading={busy} loadingText={t("Signing in…", "កំពុងចូល…")} className={cn(LOGIN_BUTTON, "mt-1")} disabled={!code.trim() || (!scan && !password)}>
            {submitLabel}
          </Button>
        </form>
        {!scan && <p className="mt-4 text-center text-xs text-fg-muted">
          {t("Your first password is 123.", "ពាក្យសម្ងាត់ដំបូងគឺ 123។")}{" "}
          <a href="/my-calendar" className="font-semibold underline underline-offset-2">{t("Change it", "ប្តូរពាក្យសម្ងាត់")}</a>
        </p>}
      </div>
      <OfficeContact className="mt-6" />
    </div>
  );
}
