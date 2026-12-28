"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Lock, UserCheck } from "@/components/icons";
import { GLASS_INPUT, OfficeContact, LOGIN_BUTTON } from "@/components/public";
import { Button, Checkbox, Input, PasswordInput } from "@/components/ui";
import { LECTURER_PORTAL } from "@/config/navigation";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useIsClient } from "@/hooks/use-is-client";
import { getErrorMessage } from "@/lib/api/errors";
import { landingPath } from "@/lib/auth/redirect";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { LecturerFrame } from "./lecturer-frame";
import { Notice, SignOutReason } from "./login-form";

/** Lecturers sign in with their lecturer ID and go straight to their classes. */
export function LecturerLoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);

  const isClient = useIsClient();
  const reason = isClient ? new URLSearchParams(window.location.search).get("reason") : null;
  const isEmail = code.includes("@");

  const { run, pending, error } = useAsyncAction(
    async () => {
      const user = await login({ code: code.trim(), password, remember });
      router.replace(landingPath(user, new URLSearchParams(window.location.search).get("next")));
    },
    { onError: () => setPassword("") },
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim() && password && !isEmail) void run();
  };

  return (
    <LecturerFrame title={LECTURER_PORTAL} description="Lecturer portal. Use your ID card number to open your classes.">
      <SignOutReason reason={reason} />
      {!!error && (
        <Notice tone="danger" role="alert">
          {getErrorMessage(error)}
        </Notice>
      )}

      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Input
          id="lecturer-code"
          label="ID card number"
          leftIcon={UserCheck}
          name="code"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
          error={isEmail ? "Use your ID card number, not an email." : undefined}
          disabled={pending}
          className={GLASS_INPUT}
        />
        <PasswordInput id="lecturer-password" label="Password" leftIcon={Lock} name="password" required value={password} onChange={(e) => setPassword(e.target.value)} disabled={pending} className={GLASS_INPUT} />
        <Checkbox label="Keep me signed in" checked={remember} onCheckedChange={setRemember} disabled={pending} />
        <Button type="submit" size="lg" fullWidth loading={pending} loadingText="Signing in…" disabled={!code.trim() || !password || isEmail} className={cn(LOGIN_BUTTON, "mt-2")}>
          Open my classes
        </Button>
      </form>

      <p className="mb-3 mt-6 text-center text-xs text-fg-muted">Forgot your password? Ask the office to reset it.</p>
      <OfficeContact />
    </LecturerFrame>
  );
}
