"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Camera, CircleCheck, IdCard as IdCardIcon, Search } from "@/components/icons";
import { Button, Card, Input } from "@/components/ui";
import { appConfig } from "@/config/app";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { publicPhotoApi, type PublicStudent } from "./api";
import { formatCardDate, IdCard } from "./id-card";

const MAX_BYTES = 5 * 1024 * 1024;

/** Public page (no login): the student finds themselves by student ID, then uploads their photo. */
export function PhotoUploadView() {
  const [code, setCode] = useState("");
  const [student, setStudent] = useState<PublicStudent | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const fail = (err: unknown) => {
    const first = err instanceof ApiError ? Object.values(err.errors ?? {})[0]?.[0] : undefined;
    setError(first ?? getErrorMessage(err));
  };

  async function find(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setStudent(await publicPhotoApi.lookup(code.trim()));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function upload(e: FormEvent) {
    e.preventDefault();
    if (busy || !file || !student) return;
    setBusy(true);
    setError(null);
    try {
      setStudent(await publicPhotoApi.upload(student.student_code, file));
      setFile(null);
      setDone(true);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  function choose(picked: File | undefined) {
    setError(null);
    setDone(false);
    if (!picked) return setFile(null);
    if (!/^image\/(png|jpeg)$/.test(picked.type)) return setError("Please choose a JPG or PNG image.");
    if (picked.size > MAX_BYTES) return setError("The image is larger than 5 MB. Choose a smaller one.");
    setFile(picked);
  }

  return (
    <div className="space-y-6">
      <div className="text-center">
        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-xl bg-primary text-primary-fg">
          <IdCardIcon size={24} aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Upload your ID card photo</h1>
        <p className="mt-1.5 text-sm text-fg-muted">{appConfig.name}</p>
      </div>

      <Card>
        {!student ? (
          <form onSubmit={find} className="space-y-4">
            <Input
              label="Student ID"
              placeholder="e.g. ST0001"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              leftIcon={Search}
              required
              autoFocus
              autoComplete="off"
            />
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <Button type="submit" fullWidth loading={busy} loadingText="Searching…" disabled={!code.trim()}>
              Find my record
            </Button>
          </form>
        ) : (
          <form onSubmit={upload} className="space-y-5">
            <section aria-labelledby="review-heading" className="space-y-3">
              <h2 id="review-heading" className="text-sm font-semibold">
                Check your ID card
              </h2>
              {/* Live preview: the chosen photo appears on the card before it is uploaded. */}
              <div className="-mx-1 flex justify-center overflow-x-auto px-1 pb-1">
                <IdCard card={{ ...student, photo_url: preview ?? student.photo_url }} />
              </div>
              <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 rounded-lg border border-border bg-surface-muted p-3 text-sm">
                <ReviewRow label="Name (English)" value={student.name_en} />
                <ReviewRow label="Major" value={student.major?.name_en} />
                <ReviewRow label="ID number" value={student.student_code} mono />
                <ReviewRow label="Issue date" value={formatCardDate(student.issue_date)} />
              </dl>
              <p className="text-xs text-fg-muted">If any of this is wrong, contact the registration office before your card is printed.</p>
            </section>

            <div>
              <label
                htmlFor="photo"
                className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed border-border-strong p-6 text-center transition-colors hover:bg-surface-muted focus-within:ring-2 focus-within:ring-ring"
              >
                {preview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                  <img src={preview} alt="Your selected photo" className="h-48 w-36 rounded-md object-cover" />
                ) : (
                  <Camera size={28} className="text-fg-subtle" aria-hidden="true" />
                )}
                <span className="text-sm font-medium">{file ? file.name : student.photo_url ? "Choose a new photo" : "Choose a photo"}</span>
                <span className="text-xs text-fg-muted">JPG or PNG, up to 5 MB</span>
                <input id="photo" type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => choose(e.target.files?.[0])} />
              </label>
              <ul className="mt-3 list-disc space-y-0.5 pl-5 text-xs text-fg-muted">
                <li>Face the camera, head and shoulders, plain light background.</li>
                <li>No sunglasses, hats or filters. Portrait (3:4) works best.</li>
              </ul>
            </div>

            {done && (
              <p role="status" className="flex items-center gap-2 rounded-md bg-success-soft px-3 py-2 text-sm text-success-soft-fg">
                <CircleCheck size={16} aria-hidden="true" /> Your photo was uploaded. You can replace it any time.
              </p>
            )}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}

            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => { setStudent(null); setFile(null); setDone(false); setError(null); }}>
                Not me
              </Button>
              <Button type="submit" className="flex-1" loading={busy} loadingText="Uploading…" disabled={!file}>
                Upload photo
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}

function ReviewRow({ label, value, mono }: { label: string; value: string | null | undefined; mono?: boolean }) {
  return (
    <>
      <dt className="text-fg-muted">{label}</dt>
      <dd className={mono ? "font-mono font-medium" : "font-medium"}>{value || "—"}</dd>
    </>
  );
}
