"use client";

import { useState, type FormEvent } from "react";
import { Search } from "@/components/icons";
import { Button, Card, ErrorState, Input, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { calendarApi, type StudentAccount } from "./api";

/** The office's control of student sign-ins: locked IDs are listed; any ID can be looked up. */
export function StudentAccounts() {
  const toast = useToast();
  const [typed, setTyped] = useState("");
  const [code, setCode] = useState("");
  const request = useRequest((signal) => calendarApi.accounts(code, signal), ["student-accounts", code]);
  const open = useAsyncAction((account: StudentAccount, action: "unlock" | "reset") => calendarApi.openAccount(account.student_code, action), {
    onSuccess: () => {
      toast.success("Saved");
      request.refetch();
    },
    onError: (e) => toast.error("Could not save", { description: getErrorMessage(e) }),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setCode(typed.trim());
  };

  return (
    <Card title="Student sign-ins" description="Password 123 until the student changes it. 3 wrong tries lock the ID. Used for the calendar, attendance check-in and Digital Docs.">
      <form onSubmit={submit} className="mb-3 flex max-w-md items-end gap-2">
        <Input id="account-code" label="Student ID" value={typed} onChange={(e) => setTyped(e.target.value)} containerClassName="flex-1" />
        <Button type="submit" variant="outline" leftIcon={Search} loading={!!code && request.loading}>Look up</Button>
      </form>
      {request.error ? (
        <ErrorState compact error={request.error} onRetry={request.refetch} />
      ) : !request.data?.length ? (
        <p className="text-sm text-fg-muted">{request.loading ? "Loading…" : "No ID is locked."}</p>
      ) : (
        <ul className="divide-y divide-border">
          {request.data.map((a) => (
            <li key={a.student_code} className="flex flex-wrap items-center gap-3 py-2">
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold tabular-nums">
                  {a.student_code}
                  {a.locked && <span className="ml-2 rounded-full bg-danger-soft px-2 py-0.5 text-xs text-danger-soft-fg">Locked</span>}
                </p>
                <p className="text-fg-muted">
                  {a.own_password ? "Own password" : "Default password"} · wrong tries: {a.failed_sign_ins}
                </p>
              </div>
              {(a.locked || a.failed_sign_ins > 0) && <Button size="sm" disabled={open.pending} onClick={() => void open.run(a, "unlock")}>Unlock</Button>}
              {a.exists && <Button size="sm" variant="outline" disabled={open.pending || (!a.own_password && !a.locked)} onClick={() => void open.run(a, "reset")}>Reset to 123</Button>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
