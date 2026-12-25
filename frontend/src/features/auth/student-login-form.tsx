"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ChevronRight, GraduationCap, Lock, QrCode, User } from "@/components/icons";
import { firstErrorMessage, GLASS_BUTTON, GLASS_INPUT, OfficeContact, PublicLanguageToggle, usePublicLang } from "@/components/public";
import { Button, Input, PasswordInput } from "@/components/ui";
import { portalSession, publicPhotoApi } from "@/features/id-cards/api";
import { useAsyncAction } from "@/hooks/use-async-action";
import { cn } from "@/lib/cn";
import { LecturerFrame } from "./lecturer-frame";
import { Notice } from "./login-form";

/**
 * Students have no account: their ID and the portal password open their ID card page (/id-photo). Attendance
 * is not started here: the QR on the lecturer's screen opens the check-in, so the page says so first.
 */
export function StudentLoginForm() {
  const router = useRouter();
  const { t } = usePublicLang();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const isEmail = code.includes("@");

  const { run, pending, error } = useAsyncAction(
    async () => {
      // Keep the session key, so /id-photo continues this sign-in instead of counting another.
      const signedIn = await publicPhotoApi.login({ student_code: code.trim(), password });
      portalSession.save(signedIn.credentials);
      router.push("/id-photo");
    },
    { onError: () => setPassword("") },
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim() && password && !isEmail) void run();
  };

  return (
    <LecturerFrame role="student" title={t("Student sign in", "និស្សិតចូលប្រើ")} description={t("Use your student ID.", "ប្រើអត្តលេខនិស្សិតរបស់អ្នក។")}>
      <div className="mb-5 flex justify-center lg:justify-start">
        <PublicLanguageToggle />
      </div>
      <div className="mb-5 flex items-start gap-3 rounded-2xl bg-info-soft p-3.5 text-sm text-info-soft-fg">
        <QrCode className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-semibold">{t("Attendance in class?", "ស្រង់វត្តមានក្នុងថ្នាក់?")}</p>
          <p className="mt-0.5">{t("Do not sign in here. Open your camera and scan the QR code on the lecturer's screen.", "មិនបាច់ចូលប្រើនៅទីនេះទេ។ សូមបើកកាមេរ៉ា ហើយស្កេន QR លើអេក្រង់របស់សាស្ត្រាចារ្យ។")}</p>
        </div>
      </div>

      {!!error && (
        <Notice tone="danger" role="alert">
          {firstErrorMessage(error)}
        </Notice>
      )}
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Input
          id="student-code"
          label={t("Student ID", "អត្តលេខនិស្សិត")}
          leftIcon={User}
          name="student_code"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
          error={isEmail ? t("This is an email. Office staff sign in under “Office”.", "នេះជាអ៊ីមែល។ បុគ្គលិកសូមចូលតាម «ការិយាល័យ»។") : undefined}
          disabled={pending}
          className={GLASS_INPUT}
        />
        <PasswordInput id="student-password" label={t("Password", "ពាក្យសម្ងាត់")} leftIcon={Lock} name="password" required value={password} onChange={(e) => setPassword(e.target.value)} disabled={pending} className={GLASS_INPUT} />
        <Button type="submit" size="lg" fullWidth loading={pending} loadingText={t("Signing in…", "កំពុងចូល…")} disabled={!code.trim() || !password || isEmail} className={cn(GLASS_BUTTON, "mt-2")}>
          {t("Open my ID card", "បើកកាតនិស្សិតរបស់ខ្ញុំ")}
        </Button>
      </form>

      <Link href="/attendance-report" className="mb-6 mt-4 flex min-h-12 items-center gap-3 rounded-2xl border border-border/70 bg-white/40 px-4 text-sm font-semibold hover:bg-white/70 dark:bg-white/5 dark:hover:bg-white/10">
        <GraduationCap className="size-5 text-primary" aria-hidden="true" />
        {t("My attendance and report card", "វត្តមាន និងរបាយការណ៍ពិន្ទុរបស់ខ្ញុំ")}
        <ChevronRight className="ml-auto size-4 text-fg-muted" aria-hidden="true" />
      </Link>
      <OfficeContact />
    </LecturerFrame>
  );
}
