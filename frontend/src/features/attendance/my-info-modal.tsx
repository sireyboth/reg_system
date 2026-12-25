"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { Lock } from "@/components/icons";
import { Button, ErrorState, Input, Modal, Skeleton, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { attendanceApi, type MyInfo } from "./api";

const FORM = "my-info-form";

/** A lecturer's own name and phone. The ID belongs to the office. */
export function MyInfoModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const { data, error, refetch } = useRequest((signal) => attendanceApi.myInfo(signal), "attendance-my-info");
  const save = useAsyncAction((input: Omit<MyInfo, "code">) => attendanceApi.saveMyInfo(input), {
    onSuccess: () => {
      toast.success("Your information is saved");
      onSaved();
    },
  });

  return (
    <Modal
      open
      size="sm"
      title="My information"
      description="You can change your name and phone number."
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button type="submit" form={FORM} loading={save.pending} disabled={!data}>
            Save
          </Button>
        </>
      }
    >
      {error && !data ? (
        <ErrorState compact title="Could not load your information" error={error} onRetry={refetch} />
      ) : !data ? (
        <div role="status" aria-label="Loading your information" className="space-y-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-14 rounded-lg" />
          ))}
        </div>
      ) : (
        <InfoForm value={data} pending={save.pending} error={save.error} onSave={(input) => void save.run(input)} />
      )}
    </Modal>
  );
}

function InfoForm({ value, pending, error, onSave }: { value: MyInfo; pending: boolean; error: unknown; onSave: (input: Omit<MyInfo, "code">) => void }) {
  const [form, setForm] = useState({ name_en: value.name_en, name_kh: value.name_kh ?? "", phone: value.phone ?? "" });
  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value })),
    error: error instanceof ApiError ? error.fieldError(key) : undefined,
    disabled: pending,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave({ name_en: form.name_en.trim(), name_kh: form.name_kh.trim() || null, phone: form.phone.trim() || null });
  };
  return (
    <form id={FORM} onSubmit={submit} noValidate className="space-y-4">
      {!!error && !(error instanceof ApiError && error.isValidation) && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
          {getErrorMessage(error)}
        </p>
      )}
      <Input id="my-name" label="English name" required maxLength={255} autoComplete="name" {...field("name_en")} />
      <Input id="my-name-kh" label="Khmer name" maxLength={255} {...field("name_kh")} />
      <Input id="my-phone" label="Phone number" type="tel" maxLength={30} autoComplete="tel" {...field("phone")} />
      <Input id="my-code" label="Lecturer ID" leftIcon={Lock} value={value.code ?? ""} disabled hint="Only the office can change your ID." />
    </form>
  );
}
