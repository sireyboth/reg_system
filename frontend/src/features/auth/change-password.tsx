"use client";

import { useState, type FormEvent } from "react";
import { KeyRound, Lock, LogOut } from "@/components/icons";
import { GLASS_BUTTON, GLASS_INPUT, KbachBackdrop } from "@/components/public";
import { Button, Modal, PasswordInput, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { authService } from "@/lib/auth/auth-service";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { LecturerFrame } from "./lecturer-frame";

/** Same as the backend rule (LecturerSessionController::changePassword). */
const MIN_LENGTH = 8;

function usePasswordForm(onDone: () => void) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const save = useAsyncAction(() => authService.changePassword({ current_password: current, password: next, password_confirmation: again }), { onSuccess: onDone });
  const field = (name: string) => (save.error instanceof ApiError ? save.error.fieldError(name) : undefined);
  const problem = save.error && !(save.error instanceof ApiError && save.error.isValidation) ? getErrorMessage(save.error) : null;
  const ready = !!current && next.length >= MIN_LENGTH && next === again;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) void save.run();
  };

  const fields = (className?: string) => (
    <>
      {problem && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
          {problem}
        </p>
      )}
      <PasswordInput id="pw-current" label="Password you have now" leftIcon={Lock} required value={current} onChange={(e) => setCurrent(e.target.value)} error={field("current_password")} disabled={save.pending} className={className} />
      <PasswordInput
        id="pw-new"
        label="New password"
        hint={`At least ${MIN_LENGTH} characters.`}
        autoComplete="new-password"
        leftIcon={KeyRound}
        required
        value={next}
        onChange={(e) => setNext(e.target.value)}
        error={field("password")}
        disabled={save.pending}
        className={className}
      />
      <PasswordInput
        id="pw-again"
        label="New password again"
        autoComplete="new-password"
        leftIcon={KeyRound}
        required
        value={again}
        onChange={(e) => setAgain(e.target.value)}
        error={again && next !== again ? "The two passwords are not the same." : undefined}
        disabled={save.pending}
        className={className}
      />
    </>
  );
  return { fields, submit, ready, pending: save.pending };
}

/** Shown instead of the app until a first-time (or reset) password is replaced. */
export function FirstPasswordScreen() {
  const { user, refresh, logout } = useAuth();
  const toast = useToast();
  const form = usePasswordForm(() => {
    toast.success("Password changed");
    refresh();
  });

  return (
    <div className="relative isolate">
      <KbachBackdrop />
      <main className="flex min-h-dvh items-center justify-center px-4 py-10">
        <LecturerFrame title="Choose your own password" description={`Welcome, ${user?.name}. The password you signed in with is only for the first time.`}>
          <form onSubmit={form.submit} noValidate className="flex flex-col gap-4">
            {form.fields(GLASS_INPUT)}
            <Button type="submit" size="lg" fullWidth loading={form.pending} loadingText="Saving…" disabled={!form.ready} className={cn(GLASS_BUTTON, "mt-2")}>
              Save and continue
            </Button>
            <Button type="button" variant="ghost" leftIcon={LogOut} disabled={form.pending} onClick={() => void logout()}>
              Sign out
            </Button>
          </form>
        </LecturerFrame>
      </main>
    </div>
  );
}

export function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const form = usePasswordForm(() => {
    toast.success("Password changed");
    onClose();
  });
  return (
    <Modal
      open
      size="sm"
      title="Change password"
      onClose={onClose}
      dismissible={!form.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={form.pending}>
            Cancel
          </Button>
          <Button type="submit" form="change-password" loading={form.pending} disabled={!form.ready}>
            Change password
          </Button>
        </>
      }
    >
      <form id="change-password" onSubmit={form.submit} noValidate className="flex flex-col gap-4">
        {form.fields()}
      </form>
    </Modal>
  );
}
