"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { Icon, Info, Lock, TriangleExclamationPoint, User } from "@/components/icons";
import { GLASS_INPUT, LOGIN_BUTTON } from "@/components/public";
import { Button, Checkbox, Input, PasswordInput } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useIsClient } from "@/hooks/use-is-client";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { landingPath } from "@/lib/auth/redirect";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { LecturerFrame } from "./lecturer-frame";

type FieldErrors = { email?: ReactNode; password?: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Client checks are for fast feedback only; the backend validates the same rules authoritatively. */
function validate(email: string, password: string): FieldErrors {
  const errors: FieldErrors = {};
  if (!email) errors.email = "Enter your work email.";
  // An ID typed here is a lecturer on the wrong page: say where to go.
  else if (!email.includes("@"))
    errors.email = (
      <>
        This is the office sign-in and needs an email. With a lecturer ID, go to{" "}
        <Link href="/lecturer" className="font-semibold underline">
          Lecturer
        </Link>
        .
      </>
    );
  else if (!EMAIL_PATTERN.test(email)) errors.email = "Enter a valid email address.";
  if (!password) errors.password = "Enter your password.";
  return errors;
}

/** Office staff: work email. Lecturers have their own page, which never links here. */
export function LoginForm() {
  const { login, mode } = useAuth();
  const router = useRouter();
  const isClient = useIsClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const reason = isClient ? new URLSearchParams(window.location.search).get("reason") : null;

  const { run, pending, error } = useAsyncAction(
    async () => {
      const user = await login({ email: email.trim(), password, remember });
      router.replace(landingPath(user, new URLSearchParams(window.location.search).get("next")));
    },
    {
      onError: (err) => {
        if (err instanceof ApiError && err.isValidation) {
          setFieldErrors({ email: err.fieldError("email"), password: err.fieldError("password") });
        }
        // Never keep a rejected password in memory longer than needed.
        setPassword("");
      },
    },
  );

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errors = validate(email.trim(), password);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    void run();
  };

  // Field-level 422 errors are shown on the inputs; everything else as a form-level alert.
  const formError =
    error && !(error instanceof ApiError && error.isValidation && Object.keys(error.errors).length > 0)
      ? getErrorMessage(error)
      : null;

  return (
    <LecturerFrame title="Office sign in" description="For the Registrar's Office and staff. Use your work email.">
      <SignOutReason reason={reason} />
      {mode === "mock" && (
        <Notice tone="warning">Development mock auth: any email and password are accepted. Nothing is sent to the backend.</Notice>
      )}
      {formError && (
        <Notice tone="danger" role="alert">
          {formError}
        </Notice>
      )}

      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <Input
          label="Work email"
          leftIcon={User}
          type="text"
          inputMode="email"
          name="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fieldErrors.email}
          disabled={pending}
          className={GLASS_INPUT}
        />
        <PasswordInput
          label="Password"
          leftIcon={Lock}
          name="password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={fieldErrors.password}
          disabled={pending}
          className={GLASS_INPUT}
        />
        <Checkbox label="Keep me signed in" checked={remember} onCheckedChange={setRemember} disabled={pending} />
        <Button type="submit" size="lg" fullWidth loading={pending} loadingText="Signing in…" className={cn(LOGIN_BUTTON, "mt-2")}>
          Sign in to the office
        </Button>
      </form>
      <p className="mt-6 text-center text-xs text-fg-muted">
        Are you a lecturer?{" "}
        <Link href="/lecturer" className="font-semibold text-fg underline underline-offset-2">
          Lecturer sign in
        </Link>
      </p>
    </LecturerFrame>
  );
}

/** Why the user is back on a sign-in page. */
export function SignOutReason({ reason }: { reason: string | null }) {
  if (reason === "expired") return <Notice tone="warning">Your session expired. Please sign in again.</Notice>;
  if (reason === "logged-out") return <Notice tone="info">You have been signed out.</Notice>;
  return null;
}

export function Notice({
  tone,
  role,
  children,
}: {
  tone: "info" | "warning" | "danger";
  role?: "alert";
  children: React.ReactNode;
}) {
  const styles = {
    info: "bg-info-soft text-info-soft-fg",
    warning: "bg-warning-soft text-warning-soft-fg",
    danger: "bg-danger-soft text-danger-soft-fg",
  };
  return (
    <div role={role} className={`mb-4 flex items-start gap-2.5 rounded-md px-3 py-2.5 text-[13px] ${styles[tone]}`}>
      <Icon icon={tone === "info" ? Info : TriangleExclamationPoint} size={16} className="mt-0.5" />
      <span>{children}</span>
    </div>
  );
}
