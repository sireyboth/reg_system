"use client";

import { useState, type FormEvent } from "react";
import { Lock, Smartphone } from "@/components/icons";
import { firstErrorMessage, PublicCard, usePublicLang } from "@/components/public";
import { Button, Input, PasswordInput } from "@/components/ui";
import { publicAttendanceApi, type phoneToken } from "./api";

type Phone = NonNullable<ReturnType<typeof phoneToken.load>>;

/** First time on this phone: student ID + portal password. Also used by the report card page. */
export function PhoneSignIn({ submitLabel, onSignedIn }: { submitLabel: string; onSignedIn: (phone: Phone) => void }) {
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
      onSignedIn(await publicAttendanceApi.signIn(code.trim(), password));
    } catch (err) {
      setError(firstErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <PublicCard>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Input id="att-code" label={t("Student ID", "អត្តលេខនិស្សិត")} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="username" inputMode="text" required className="text-base" />
        <PasswordInput id="att-password" label={t("Password", "ពាក្យសម្ងាត់")} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required className="text-base" />
        {error && (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" fullWidth leftIcon={Lock} loading={busy} loadingText={t("Signing in…", "កំពុងចូល…")} className="h-12 rounded-2xl text-base font-semibold" disabled={!code.trim() || !password}>
          {submitLabel}
        </Button>
        <p className="flex items-start gap-2 text-xs text-fg-muted">
          <Smartphone size={16} className="mt-0.5 shrink-0" />
          {t(
            "Use your own phone: your student ID will be linked to this phone, and only this phone can check in for you. Scan with the camera app, not Telegram.",
            "សូមប្រើទូរស័ព្ទផ្ទាល់ខ្លួន៖ អត្តលេខរបស់អ្នកនឹងត្រូវភ្ជាប់ជាមួយទូរស័ព្ទនេះ ហើយមានតែទូរស័ព្ទនេះទេដែលអាចស្រង់វត្តមានឲ្យអ្នកបាន។ សូមស្កេនដោយកម្មវិធីកាមេរ៉ា មិនមែន Telegram ទេ។",
          )}
        </p>
      </form>
    </PublicCard>
  );
}
