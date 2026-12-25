"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Icon, Info, Lock, TriangleExclamationPoint, User } from "@/components/icons";
import { Button, Checkbox, Input, PasswordInput } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { safeRedirectPath } from "@/lib/auth/redirect";
import { useIsClient } from "@/hooks/use-is-client";
import { useAuth } from "@/providers/auth-provider";
import { cn } from "@/lib/cn";
import { portalSession, publicPhotoApi } from "@/features/id-cards/api";
import { GLASS_BUTTON, GLASS_CARD, GLASS_INPUT } from "@/components/public";

type FieldErrors = { email?: string; password?: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Staff sign in with an email address; anything without "@" is a student ID. */
const isStudentId = (value: string) => value !== "" && !value.includes("@");

/** Client checks are for fast feedback only; the backend validates the same rules authoritatively. */
function validate(email: string, password: string): FieldErrors {
  const errors: FieldErrors = {};
  if (!email) errors.email = "Enter your email or student ID.";
  else if (!isStudentId(email) && !EMAIL_PATTERN.test(email)) errors.email = "Enter a valid email address.";
  if (!password) errors.password = "Enter your password.";
  return errors;
}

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
      // Students: no account, just their ID and the portal password. They go to their ID card page.
      if (isStudentId(email.trim())) {
        const credentials = { student_code: email.trim(), password };
        // Keep the session key, so /id-photo continues this sign-in instead of counting another.
        const signedIn = await publicPhotoApi.login(credentials);
        portalSession.save(signedIn.credentials);
        router.push("/id-photo");
        return;
      }
      await login({ email: email.trim(), password, remember });
      const next = new URLSearchParams(window.location.search).get("next");
      router.replace(safeRedirectPath(next));
    },
    {
      onError: (err) => {
        if (err instanceof ApiError && err.isValidation) {
          setFieldErrors({
            email: err.fieldError("email") ?? err.fieldError("student_code"),
            password: err.fieldError("password"),
          });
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
    // Frosted glass card over the kbach backdrop (app/(auth)/layout.tsx), in the university palette:
    // white glass in light mode, smoky navy glass in dark mode.
    <div
      data-accent="wu"
      className={cn(GLASS_CARD, "w-full max-w-[420px] sm:p-9")}
    >
      <div className="mb-7 text-center">
        <span className="mx-auto mb-4 grid size-16 place-items-center rounded-2xl bg-white shadow-lg ring-1 ring-white/40">
          {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
          <img src="/logo_wu.webp" alt="Western University" className="h-11 w-auto" />
        </span>
        <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight text-fg">Sign in</h1>
        <p className="mt-1.5 text-sm text-fg-muted">Staff: use your work email. Students: use your student ID.</p>
      </div>

      {reason === "expired" && <Notice tone="warning">Your session expired. Please sign in again.</Notice>}
      {reason === "logged-out" && <Notice tone="info">You have been signed out.</Notice>}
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
          label="Email or student ID"
          placeholder="Email or student ID"
          leftIcon={User}
          type="text"
          name="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fieldErrors.email}
          disabled={pending}
          className={GLASS_INPUT}
        />
        <PasswordInput
          label="Password"
          placeholder="Password"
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
        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={pending}
          loadingText="Signing in…"
          className={cn(GLASS_BUTTON, "mt-2")}
        >
          Sign in
        </Button>
      </form>

      <Link href="/lecturer" className="mt-6 block rounded-md text-center text-sm font-medium text-fg underline-offset-4 hover:underline">
        Lecturer? Sign in with your lecturer ID
      </Link>
      <p className="mt-5 text-center text-xs text-fg-muted">For staff and students of Western University.</p>
    </div>
  );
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
