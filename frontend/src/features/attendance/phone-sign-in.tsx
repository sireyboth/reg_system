"use client";

import { useState, type FormEvent } from "react";
import { Lock, Smartphone, User } from "@/components/icons";
import { firstErrorMessage, GLASS_CARD, GLASS_INPUT, KbachBackdrop, OfficeContact, usePublicLang, LOGIN_BUTTON } from "@/components/public";
import { Button, Input, PasswordInput } from "@/components/ui";
import { cn } from "@/lib/cn";
import { publicAttendanceApi } from "./api";
import type { Phone } from "./student-app";

/** First time on this phone: student ID + portal password. Used by the check-in and the report card page. */
export function PhoneSignIn({ title, submitLabel, scan, onSignedIn }: { title: string; submitLabel: string; scan?: { session: string; token: string }; onSignedIn: (phone: Phone) => void }) {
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
      onSignedIn(await publicAttendanceApi.signIn(code.trim(), password, scan));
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
          <p className="mt-1 text-sm text-fg-muted">{t("Sign in once on your own phone", "ចូលប្រើម្តងលើទូរស័ព្ទផ្ទាល់ខ្លួនរបស់អ្នក")}</p>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Input id="att-code" label={t("Student ID", "អត្តលេខនិស្សិត")} leftIcon={User} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="username" inputMode="text" required className={GLASS_INPUT} />
          <PasswordInput id="att-password" label={t("Password", "ពាក្យសម្ងាត់")} leftIcon={Lock} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required className={GLASS_INPUT} />
          {error && (
            <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" fullWidth loading={busy} loadingText={t("Signing in…", "កំពុងចូល…")} className={cn(LOGIN_BUTTON, "mt-1")} disabled={!code.trim() || !password}>
            {submitLabel}
          </Button>
        </form>
        <p className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-fg-muted">
          <Smartphone size={16} className="mt-0.5 shrink-0" />
          {t(
            "One phone, one student ID: this phone will work only for your ID, and your ID only on this phone. Scan with the camera app, not Telegram.",
            "ទូរស័ព្ទមួយ សម្រាប់អត្តលេខមួយ៖ ទូរស័ព្ទនេះប្រើបានតែសម្រាប់អត្តលេខរបស់អ្នក ហើយអត្តលេខរបស់អ្នកប្រើបានតែលើទូរស័ព្ទនេះ។ សូមស្កេនដោយកម្មវិធីកាមេរ៉ា មិនមែន Telegram ទេ។",
          )}
        </p>
      </div>
      <OfficeContact className="mt-6" />
    </div>
  );
}
