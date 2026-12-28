"use client";

import { useState, type ChangeEvent } from "react";
import { Camera } from "@/components/icons";
import { Button, Modal, useToast } from "@/components/ui";
import { Avatar } from "@/components/ui/avatar";
import { PhotoError, shrinkPhoto } from "@/features/id-cards/shrink-photo";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";

/** A lecturer's profile picture, saved as soon as it is chosen. Not an ID card photo: no face or quality check. */
export function LecturerPhotoModal({ onClose }: { onClose: () => void }) {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = ""; // the same file can be chosen again
    if (!picked || busy) return;
    setBusy(true);
    setError(null);
    try {
      const photo = await shrinkPhoto(picked);
      const body = new FormData();
      body.append("photo", photo);
      await api.post("/lecturer/photo", body, { timeoutMs: 60_000 });
      refresh();
      toast.success("Photo saved");
    } catch (e) {
      setError(e instanceof PhotoError ? e.message : getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title="My photo" onClose={onClose} dismissible={!busy} footer={<Button variant="outline" disabled={busy} onClick={onClose}>Close</Button>}>
      <div className="flex flex-col items-center gap-4 text-center">
        <Avatar name={user?.name ?? ""} src={user?.avatarUrl} size="lg" className="size-32 text-3xl" />
        <p className="text-sm text-fg-muted">Your profile picture in the lecturer portal.</p>
        {error && <p role="alert" className="text-sm font-medium text-danger">{error}</p>}
        <label className="pressable inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-fg focus-within:shadow-[var(--focus-ring)]">
          <Camera aria-hidden className="size-4" />
          {busy ? "Checking and saving…" : user?.avatarUrl ? "Change photo" : "Upload photo"}
          <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => void choose(e)} />
        </label>
      </div>
    </Modal>
  );
}
