"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Icon, Info, TriangleExclamationPoint } from "@/components/icons";
import { Button, Checkbox, Input, PasswordInput } from "@/components/ui";
import { appConfig } from "@/config/app";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { safeRedirectPath } from "@/lib/auth/redirect";
import { useIsClient } from "@/hooks/use-is-client";
import { useAuth } from "@/providers/auth-provider";
import { portalSession, publicPhotoApi } from "@/features/id-cards/api";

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
        await publicPhotoApi.login(credentials);
        portalSession.save(credentials);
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
    <div className="w-full max-w-[420px]">
      <div className="mb-6 flex items-center justify-center gap-3">
        <span className="brand-mark inline-flex size-10 items-center justify-center rounded-md text-base font-bold">
          {appConfig.shortName.charAt(0)}
        </span>
        <div className="leading-tight">
          <p className="text-base font-semibold">{appConfig.name}</p>
          <p className="text-xs text-fg-muted">{appConfig.description}</p>
        </div>
      </div>

      <div className="rounded-xl border border-border border-t-[3px] border-t-primary bg-surface p-6 shadow-md sm:p-8">
        <h1 className="text-xl font-semibold">Sign in</h1>
        <p className="mb-6 mt-1 text-sm text-fg-muted">Staff: use your work email. Students: use your student ID.</p>
        {reason === "expired" && (
          <Notice tone="warning">Your session expired. Please sign in again.</Notice>
        )}
        {reason === "logged-out" && <Notice tone="info">You have been signed out.</Notice>}
        {mode === "mock" && (
          <Notice tone="warning">
            Development mock auth: any email and password are accepted. Nothing is sent to the backend.
          </Notice>
        )}
        {formError && (
          <Notice tone="danger" role="alert">
            {formError}
          </Notice>
        )}

        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <Input
            label="Email or student ID"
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
          />
          <PasswordInput
            label="Password"
            name="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
            disabled={pending}
          />
          <Checkbox
            label="Keep me signed in"
            checked={remember}
            onCheckedChange={setRemember}
            disabled={pending}
          />
          <Button type="submit" size="lg" fullWidth loading={pending} loadingText="Signing in…" className="mt-2">
            Sign in
          </Button>
        </form>
      </div>
      <p className="mt-6 text-center text-xs text-fg-subtle">For staff and students of {appConfig.name}.</p>
    </div>
  );
}

function Notice({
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
