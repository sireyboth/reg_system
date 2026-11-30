"use client";

import { useRef, useState, type FormEvent } from "react";
import { CircleCheck, Icon, Search } from "@/components/icons";
import {
  Badge,
  Button,
  Checkbox,
  Input,
  PageContainer,
  PageHeader,
  PasswordInput,
  RadioGroup,
  SearchInput,
  Select,
  Switch,
  useToast,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { DemoSection } from "./demo-section";
import { wait } from "./demo-data";

type FormState = {
  name: string;
  email: string;
  password: string;
  department: string;
  contact: "email" | "phone";
  terms: boolean;
};

const initial: FormState = { name: "", email: "", password: "", department: "", contact: "email", terms: false };

export function FormsView() {
  const toast = useToast();
  const [form, setForm] = useState<FormState>(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [notifications, setNotifications] = useState(true);
  const [savingSwitch, setSavingSwitch] = useState(false);
  const [searchLog, setSearchLog] = useState<string[]>([]);
  const executions = useRef(0);
  const [executionCount, setExecutionCount] = useState(0);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const submit = useAsyncAction(
    async () => {
      executions.current += 1;
      setExecutionCount(executions.current);
      await wait(1500); // stands in for api.post("/...", form, { idempotencyKey: true })
    },
    {
      onSuccess: () => {
        toast.success("Account created", { description: `${form.name} can now sign in.` });
        setForm(initial);
      },
    },
  );

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: typeof errors = {};
    if (!form.name.trim()) next.name = "Name is required.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) next.email = "Enter a valid email address.";
    if (form.password.length < 8) next.password = "Use at least 8 characters.";
    if (!form.department) next.department = "Choose a department.";
    if (!form.terms) next.terms = "You must accept the terms.";
    setErrors(next);
    if (Object.keys(next).length) return;
    void submit.run();
  };

  return (
    <PageContainer>
      <PageHeader
        title="Forms"
        description="Form controls share one Field layout for labels, hints and errors. Submission is locked while pending to prevent duplicates."
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <DemoSection title="Create account" description="Client validation gives fast feedback; the server remains the authority.">
          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Full name" required value={form.name} onChange={(e) => set("name", e.target.value)} error={errors.name} disabled={submit.pending} />
              <Input
                label="Email"
                type="email"
                required
                value={form.email}
                onChange={(e) => set("email", e.target.value)}
                error={errors.email}
                hint="Used for sign-in and notifications."
                disabled={submit.pending}
              />
            </div>
            <PasswordInput
              label="Password"
              required
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => set("password", e.target.value)}
              error={errors.password}
              hint="At least 8 characters."
              disabled={submit.pending}
            />
            <Select
              label="Department"
              required
              placeholder="Select a department"
              value={form.department}
              onValueChange={(v) => set("department", v)}
              error={errors.department}
              disabled={submit.pending}
              options={[
                { value: "admissions", label: "Admissions" },
                { value: "finance", label: "Finance" },
                { value: "academic", label: "Academic affairs" },
                { value: "it", label: "IT", disabled: true },
              ]}
            />
            <RadioGroup
              legend="Preferred contact"
              orientation="horizontal"
              value={form.contact}
              onChange={(v) => set("contact", v)}
              disabled={submit.pending}
              options={[
                { value: "email", label: "Email" },
                { value: "phone", label: "Phone" },
              ]}
            />
            <Checkbox
              label="I accept the terms of use"
              checked={form.terms}
              onCheckedChange={(checked) => set("terms", checked)}
              error={errors.terms}
              disabled={submit.pending}
            />
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
              <Button type="submit" loading={submit.pending} loadingText="Creating…">
                Create account
              </Button>
              <Button type="button" variant="ghost" onClick={() => { setForm(initial); setErrors({}); }} disabled={submit.pending}>
                Reset
              </Button>
              <span className="ml-auto text-xs text-fg-muted">
                Submissions executed: <Badge tone="primary">{executionCount}</Badge>
              </span>
            </div>
            <p className="text-xs text-fg-muted">
              Try double-clicking or pressing Enter repeatedly: the counter only increases once per submission.
            </p>
          </form>
        </DemoSection>

        <div className="flex flex-col gap-6">
          <DemoSection title="Search" description="Debounced 300ms — the request fires after typing pauses.">
            <SearchInput
              placeholder="Search records…"
              onSearch={(value) => setSearchLog((log) => [value || "(cleared)", ...log].slice(0, 5))}
            />
            <ul className="mt-3 flex flex-col gap-1 text-xs text-fg-muted" aria-label="Search requests">
              {searchLog.length === 0 ? (
                <li className="flex items-center gap-1.5">
                  <Icon icon={Search} size={12} /> No requests yet
                </li>
              ) : (
                searchLog.map((entry, i) => (
                  <li key={`${entry}-${i}`} className="flex items-center gap-1.5">
                    <Icon icon={CircleCheck} size={12} className="text-success" /> request: “{entry}”
                  </li>
                ))
              )}
            </ul>
          </DemoSection>

          <DemoSection title="Switch" description="For settings that save immediately.">
            <Switch
              label="Email notifications"
              description="Receive a summary every morning."
              checked={notifications}
              loading={savingSwitch}
              onChange={async (value) => {
                setSavingSwitch(true);
                await wait(800);
                setNotifications(value);
                setSavingSwitch(false);
                toast.success(value ? "Notifications enabled" : "Notifications disabled");
              }}
            />
          </DemoSection>

          <DemoSection title="States">
            <div className="flex flex-col gap-4">
              <Input label="Disabled" disabled defaultValue="Read only value" />
              <Input label="With error" defaultValue="invalid@" error="This email address is not valid." />
              <Checkbox label="Indeterminate" indeterminate />
            </div>
          </DemoSection>
        </div>
      </div>
    </PageContainer>
  );
}
