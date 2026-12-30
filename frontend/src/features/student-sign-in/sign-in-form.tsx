"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Send } from "@/components/icons";
import { firstErrorMessage, OFFICE_TELEGRAM, usePublicLang } from "@/components/public";
import { Button } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError } from "@/lib/api/errors";
import { StudentField, StudentPasswordField } from "./fields";
import { Refused, SIGN_IN_BUTTON, TEXT_BUTTON } from "./form-parts";
import { SignInFrame } from "./sign-in-frame";

const CODE = "student-code";
const PASSWORD = "student-password";
const focus = (id: string) => document.getElementById(id)?.focus();

type Props = {
  title: { en: string; km: string };
  description: string;
  code?: string;
  onSignIn: (code: string, password: string) => Promise<void>;
  /** Without it, a link to the calendar's change-password screen. */
  onChangePassword?: () => void;
};

/** Whole-screen sign-in with student ID and password, the same on the calendar and the attendance report. */
export function StudentSignIn({ title, description, code: initial = "", onSignIn, onChangePassword }: Props) {
  const { t } = usePublicLang();
  const [code, setCode] = useState(initial);
  const [password, setPassword] = useState("");
  const [checked, setChecked] = useState(false); // problems show only after the first try
  const [attempt, setAttempt] = useState(0);
  const signIn = useAsyncAction(() => onSignIn(code.trim(), password), {
    onError: () => {
      setAttempt((n) => n + 1);
      focus(PASSWORD);
    },
  });

  const codeError = !code.trim()
    ? t("Enter your student ID.", "សូមបញ្ចូលអត្តលេខនិស្សិត។")
    : code.includes("@")
      ? t("Use your student ID, not an email.", "សូមប្រើអត្តលេខនិស្សិត មិនមែនអ៊ីមែលទេ។")
      : undefined;
  const passwordError = password ? undefined : t("Enter your password.", "សូមបញ្ចូលពាក្យសម្ងាត់។");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    if (codeError || passwordError) return focus(codeError ? CODE : PASSWORD);
    void signIn.run();
  };
  const locked = signIn.error instanceof ApiError && signIn.error.status === 423;
  const change = t("Change password", "ប្តូរពាក្យសម្ងាត់");

  return (
    <SignInFrame title={title} description={description}>
      <form onSubmit={submit} aria-label={t(title.en, title.km)} aria-busy={signIn.pending} className="space-y-4 short:space-y-3" noValidate>
        <StudentField
          id={CODE}
          label={t("Student ID", "អត្តលេខនិស្សិត")}
          placeholder="0012345"
          value={code}
          error={checked ? codeError : undefined}
          onChange={(e) => {
            setCode(e.target.value);
            signIn.reset();
          }}
          // The keyboard's "next" key goes on to the password, without calling it a mistake that it is empty.
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !code.trim() || password) return;
            e.preventDefault();
            focus(PASSWORD);
          }}
          readOnly={signIn.pending}
          autoComplete="username"
          enterKeyHint="next"
        />
        <StudentPasswordField
          id={PASSWORD}
          label={t("Password", "ពាក្យសម្ងាត់")}
          placeholder={t("Password", "ពាក្យសម្ងាត់")}
          hint={t("The first password is 123.", "ពាក្យសម្ងាត់ដំបូងគឺ 123។")}
          value={password}
          error={checked ? passwordError : undefined}
          onChange={(e) => {
            setPassword(e.target.value);
            signIn.reset();
          }}
          readOnly={signIn.pending}
          autoComplete="current-password"
          enterKeyHint="go"
        />
        {!!signIn.error && (
          <Refused attempt={attempt}>
            {firstErrorMessage(signIn.error, t)}
            {locked && (
              <a href={OFFICE_TELEGRAM.url} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center underline underline-offset-4">
                Telegram {OFFICE_TELEGRAM.display}
              </a>
            )}
          </Refused>
        )}
        <Button type="submit" size="lg" fullWidth loading={signIn.pending} loadingText={t("Signing in…", "កំពុងចូល…")} className={SIGN_IN_BUTTON}>
          {t("Sign in", "ចូល")}
        </Button>
      </form>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3">
        {onChangePassword ? (
          <button type="button" className={TEXT_BUTTON} onClick={onChangePassword}>
            {change}
          </button>
        ) : (
          <Link href="/my-calendar?password=1" className={TEXT_BUTTON}>
            {change}
          </Link>
        )}
        {/* Only the office can reset a password, so this opens its Telegram chat. */}
        <a href={OFFICE_TELEGRAM.url} target="_blank" rel="noopener noreferrer" className={TEXT_BUTTON}>
          {t("Forgot password?", "ភ្លេចពាក្យសម្ងាត់?")}
          <Send size={16} aria-label={t("Ask on Telegram", "សួរតាម Telegram")} />
        </a>
      </div>
    </SignInFrame>
  );
}
