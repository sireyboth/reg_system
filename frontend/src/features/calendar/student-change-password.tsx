"use client";

import { useState, type FormEvent } from "react";
import { firstErrorMessage, usePublicLang } from "@/components/public";
import { Check } from "@/components/icons";
import { StudentNote } from "@/components/student";
import { Button } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { StudentField, StudentPasswordField } from "@/features/student-sign-in/fields";
import { Refused, SIGN_IN_BUTTON, TEXT_BUTTON } from "@/features/student-sign-in/form-parts";
import { SignInFrame } from "@/features/student-sign-in/sign-in-frame";
import { calendarApi } from "./api";

const MIN = 6; // the server has the same rule

/** The student's one password: calendar, attendance report and Digital Docs. */
export function StudentChangePassword({ code: initial, onChanged, onClose }: { code: string; onChanged: (code: string, key: string) => void; onClose: () => void }) {
  const { t } = usePublicLang();
  const [code, setCode] = useState(initial);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [checked, setChecked] = useState(false); // problems show only after the first try
  const [attempt, setAttempt] = useState(0);
  const [done, setDone] = useState(false);
  const change = useAsyncAction(() => calendarApi.changePassword(code.trim(), current, next), {
    onSuccess: ({ key }) => {
      setDone(true);
      onChanged(code.trim(), key);
    },
    onError: () => setAttempt((n) => n + 1),
  });

  const errors = {
    "pw-code": code.trim() ? undefined : t("Enter your student ID.", "សូមបញ្ចូលអត្តលេខនិស្សិត។"),
    "pw-current": current ? undefined : t("Enter your current password.", "សូមបញ្ចូលពាក្យសម្ងាត់បច្ចុប្បន្ន។"),
    "pw-new": next.length >= MIN ? undefined : t(`Use ${MIN} characters or more.`, `សូមប្រើយ៉ាងតិច ${MIN} តួ។`),
  };
  const shown = checked ? errors : undefined;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setChecked(true);
    const wrong = Object.entries(errors).find(([, message]) => message);
    if (wrong) return document.getElementById(wrong[0])?.focus();
    void change.run();
  };

  return (
    <SignInFrame title={{ en: "Change password", km: "ប្តូរពាក្យសម្ងាត់" }} description={t("One password for the calendar and the attendance report.", "ពាក្យសម្ងាត់តែមួយ សម្រាប់ប្រតិទិន និងរបាយការណ៍វត្តមាន។")} onBack={onClose}>
      {done ? (
        <StudentNote icon={Check} title={t("Password changed", "បានប្តូរពាក្យសម្ងាត់")} action={<Button size="lg" fullWidth className={SIGN_IN_BUTTON} onClick={onClose}>{t("Continue", "បន្ត")}</Button>}>
          {t("Use the new password for the calendar and the attendance report.", "សូមប្រើពាក្យសម្ងាត់ថ្មី សម្រាប់ប្រតិទិន និងរបាយការណ៍វត្តមាន។")}
        </StudentNote>
      ) : (
        <form onSubmit={submit} aria-label={t("Change password", "ប្តូរពាក្យសម្ងាត់")} aria-busy={change.pending} className="space-y-4 short:space-y-3" noValidate>
          <StudentField id="pw-code" label={t("Student ID", "អត្តលេខនិស្សិត")} placeholder="0012345" value={code} error={shown?.["pw-code"]} onChange={(e) => setCode(e.target.value)} readOnly={change.pending} autoComplete="username" />
          <StudentPasswordField id="pw-current" label={t("Current password", "ពាក្យសម្ងាត់បច្ចុប្បន្ន")} value={current} error={shown?.["pw-current"]} onChange={(e) => setCurrent(e.target.value)} readOnly={change.pending} autoComplete="current-password" />
          <StudentPasswordField id="pw-new" label={t("New password", "ពាក្យសម្ងាត់ថ្មី")} hint={t(`${MIN} characters or more.`, `យ៉ាងតិច ${MIN} តួ។`)} value={next} error={shown?.["pw-new"]} onChange={(e) => setNext(e.target.value)} readOnly={change.pending} autoComplete="new-password" enterKeyHint="go" />
          {!!change.error && <Refused attempt={attempt}>{firstErrorMessage(change.error, t)}</Refused>}
          <Button type="submit" size="lg" fullWidth loading={change.pending} loadingText={t("Saving…", "កំពុងរក្សាទុក…")} className={SIGN_IN_BUTTON}>
            {t("Change password", "ប្តូរពាក្យសម្ងាត់")}
          </Button>
          <button type="button" className={`${TEXT_BUTTON} w-full justify-center`} onClick={onClose}>
            {t("Cancel", "បោះបង់")}
          </button>
        </form>
      )}
    </SignInFrame>
  );
}
