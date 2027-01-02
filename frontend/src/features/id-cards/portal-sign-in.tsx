"use client";

import { useState, type FormEvent } from "react";
import { firstErrorMessage, StudentTelegramLinks, usePublicLang } from "@/components/public";
import { Button } from "@/components/ui";
import { StudentField, StudentPasswordField } from "@/features/student-sign-in/fields";
import { Refused, SIGN_IN_BUTTON } from "@/features/student-sign-in/form-parts";
import { SignInFrame } from "@/features/student-sign-in/sign-in-frame";

const PROFILE_TITLE = { en: "Student profile", km: "ប្រវត្តិរូបនិស្សិត" };

/**
 * Sign-in of the profile (ID card) page, also used to open /home (registrar, 2026-12-31). Not StudentSignIn: this password is the same for every student, so there is nothing to
 * change or forget, and the page may have a reason to show (session ended, sign-in limit reached).
 */
export function PortalSignIn({ notice = null, title = PROFILE_TITLE, description, contact = true, onSignIn }: { notice?: string | null; title?: { en: string; km: string }; description?: string; /** The office's Telegram under the form. */ contact?: boolean; onSignIn: (code: string, password: string) => Promise<void> }) {
  const { t } = usePublicLang();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const problem = error ? firstErrorMessage(error, t) : attempt === 0 ? notice : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !code.trim()) return; // empty boxes: the browser points at them (required)
    setBusy(true);
    setError(null);
    setAttempt((n) => n + 1);
    try {
      await onSignIn(code.trim(), password); // this screen closes, so busy is not reset
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <SignInFrame
      title={title}
      description={description ?? t("Sign in to add your photo and download your card.", "ចូលដើម្បីបញ្ចូលរូបថត និងទាញយកកាតរបស់អ្នក។")}
    >
      <form onSubmit={submit} aria-busy={busy} className="space-y-4 short:space-y-3">
        <StudentField id="portal-code" label={t("Student ID", "អត្តលេខនិស្សិត")} placeholder="0022909" value={code} onChange={(e) => setCode(e.target.value)} readOnly={busy} autoComplete="username" enterKeyHint="next" />
        <StudentPasswordField id="portal-password" label={t("Password", "ពាក្យសម្ងាត់")} placeholder={t("Password", "ពាក្យសម្ងាត់")} value={password} onChange={(e) => setPassword(e.target.value)} readOnly={busy} autoComplete="current-password" enterKeyHint="go" />
        {problem && <Refused attempt={attempt}>{problem}</Refused>}
        <Button type="submit" size="lg" fullWidth className={SIGN_IN_BUTTON} loading={busy} loadingText={t("Signing in…", "កំពុងចូល…")}>
          {t("Sign in", "ចូល")}
        </Button>
      </form>
      <div className="mt-5 flex flex-col items-center gap-2.5 text-center short:mt-3.5">
        <p className="text-xs leading-[1.7] text-fg-muted [@media(max-height:700px)]:hidden">{t("Your student ID is on your registration papers.", "អត្តលេខនិស្សិតមាននៅលើឯកសារចុះឈ្មោះរបស់អ្នក។")}</p>
        {contact && <StudentTelegramLinks compact />}
      </div>
    </SignInFrame>
  );
}
