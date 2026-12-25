"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Lock, UserCheck } from "@/components/icons";
import { GLASS_BUTTON, GLASS_CARD, GLASS_INPUT } from "@/components/public";
import { Button, Checkbox, Input, PasswordInput } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { safeRedirectPath } from "@/lib/auth/redirect";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { Notice } from "./login-form";

/** Lecturers sign in with their lecturer ID and go straight to their classes. */
export function LecturerLoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);

  const { run, pending, error } = useAsyncAction(
    async () => {
      await login({ code: code.trim(), password, remember });
      router.replace(safeRedirectPath(new URLSearchParams(window.location.search).get("next") ?? "/attendance"));
    },
    { onError: () => setPassword("") },
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim() && password) void run();
  };

  return (
    <div data-accent="wu" className={cn(GLASS_CARD, "w-full max-w-[420px] sm:p-9")}>
      <div className="mb-7 text-center">
        <span className="mx-auto mb-4 grid size-16 place-items-center rounded-2xl bg-white shadow-lg ring-1 ring-white/40">
          {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
          <img src="/logo_wu.webp" alt="Western University" className="h-11 w-auto" />
        </span>
        <h1 className="text-[1.75rem] font-bold leading-tight tracking-tight text-fg">Lecturer sign in</h1>
        <p className="mt-1.5 text-sm text-fg-muted">Show your class QR code, mark attendance and enter grades.</p>
      </div>

      {!!error && (
        <Notice tone="danger" role="alert">
          {getErrorMessage(error)}
        </Notice>
      )}

      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Input
          id="lecturer-code"
          label="Lecturer ID"
          placeholder="Lecturer ID"
          leftIcon={UserCheck}
          name="code"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
          disabled={pending}
          className={GLASS_INPUT}
        />
        <PasswordInput id="lecturer-password" label="Password" placeholder="Password" leftIcon={Lock} name="password" required value={password} onChange={(e) => setPassword(e.target.value)} disabled={pending} className={GLASS_INPUT} />
        <Checkbox label="Keep me signed in" checked={remember} onCheckedChange={setRemember} disabled={pending} />
        <Button type="submit" size="lg" fullWidth loading={pending} loadingText="Signing in…" disabled={!code.trim() || !password} className={cn(GLASS_BUTTON, "mt-2")}>
          Sign in
        </Button>
      </form>

      <p className="mt-6 text-center text-xs text-fg-muted">After 5 wrong passwords the account is locked. The Registrar&apos;s Office can reset it.</p>
      <Link href="/login" className="mt-3 block rounded-md text-center text-sm font-medium text-fg underline-offset-4 hover:underline">
        Staff and student sign in
      </Link>
    </div>
  );
}
