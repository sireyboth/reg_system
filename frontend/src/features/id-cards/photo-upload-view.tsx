"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Camera, CircleCheck, Download, IdCard as IdCardIcon, LogOut } from "@/components/icons";
import { Button, Card, Input, PasswordInput } from "@/components/ui";
import { appConfig } from "@/config/app";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { portalSession, publicPhotoApi, type PortalCredentials, type PublicStudent } from "./api";
import { CardImageRenderer, saveImage } from "./card-image";
import { formatIssueDate, IdCard } from "./id-card";
import { PhotoError, shrinkPhoto } from "./shrink-photo";

/**
 * Student ID card portal (no accounts): the student signs in with their student ID and the shared
 * password, checks their card, uploads a photo and saves the card as an image on their phone.
 */
export function PhotoUploadView() {
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [credentials, setCredentials] = useState<PortalCredentials | null>(null);
  const [student, setStudent] = useState<PublicStudent | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [shrinking, setShrinking] = useState(false);
  const [shrunkFrom, setShrunkFrom] = useState<number | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const fail = useCallback((err: unknown) => {
    const first = err instanceof ApiError ? Object.values(err.errors ?? {})[0]?.[0] : undefined;
    setError(first ?? getErrorMessage(err));
  }, []);

  async function signIn(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const attempt = { student_code: code.trim(), password };
    try {
      setStudent(await publicPhotoApi.login(attempt));
      setCredentials(attempt);
      portalSession.save(attempt);
      setPassword("");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function upload(e: FormEvent) {
    e.preventDefault();
    if (busy || !file || !credentials) return;
    setBusy(true);
    setError(null);
    try {
      setStudent(await publicPhotoApi.upload(credentials, file));
      setFile(null);
      setDone(true);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  // Signed in already (on /login, or before a refresh): open the card straight away.
  const [resuming, setResuming] = useState(true);
  useEffect(() => {
    const saved = portalSession.load();
    (saved ? publicPhotoApi.login(saved) : Promise.resolve(null))
      .then((card) => {
        if (!card || !saved) return;
        setStudent(card);
        setCredentials(saved);
      })
      .catch(() => portalSession.clear())
      .finally(() => setResuming(false));
  }, []);

  function signOut() {
    portalSession.clear();
    setCredentials(null);
    setStudent(null);
    setFile(null);
    setDone(false);
    setError(null);
  }

  /** Large photos are shrunk to under 2 MB in the browser before upload. */
  async function choose(picked: File | undefined) {
    setError(null);
    setDone(false);
    setShrunkFrom(null);
    if (!picked) return setFile(null);
    if (picked.type && !picked.type.startsWith("image/")) return setError("Please choose a photo (JPG or PNG).");
    setShrinking(true);
    try {
      const ready = await shrinkPhoto(picked);
      setFile(ready);
      if (ready !== picked) setShrunkFrom(picked.size);
    } catch (err) {
      setFile(null);
      setError(err instanceof PhotoError ? err.message : "This photo could not be opened. Please choose a JPG or PNG image.");
    } finally {
      setShrinking(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="text-center">
        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-xl bg-primary text-primary-fg">
          <IdCardIcon size={24} aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Student ID card</h1>
        <p className="mt-1.5 text-sm text-fg-muted">{appConfig.name}</p>
      </div>

      <Card>
        {resuming ? (
          <p className="py-6 text-center text-sm text-fg-muted">Loading your card…</p>
        ) : !student || !credentials ? (
          <form onSubmit={signIn} className="space-y-4">
            <Input
              label="Student ID"
              placeholder="e.g. ST0001"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              autoFocus
              autoComplete="username"
              autoCapitalize="characters"
            />
            <PasswordInput label="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <Button type="submit" fullWidth loading={busy} loadingText="Signing in…" disabled={!code.trim() || !password}>
              Sign in
            </Button>
          </form>
        ) : (
          <form onSubmit={upload} className="space-y-5">
            <section aria-labelledby="review-heading" className="space-y-3">
              <h2 id="review-heading" className="text-sm font-semibold">
                Your ID card
              </h2>
              {/* Live preview: the chosen photo appears on the card before it is uploaded. */}
              <div className="-mx-1 flex justify-center overflow-x-auto px-1 pb-1">
                <IdCard card={{ ...student, photo_url: preview ?? student.photo_url }} />
              </div>
              <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 rounded-lg border border-border bg-surface-muted p-3 text-sm">
                <ReviewRow label="Name (English)" value={student.name_en} />
                <ReviewRow label="Name (Khmer)" value={student.name_kh} />
                <ReviewRow label="Major" value={student.major?.name_en} />
                <ReviewRow label="Faculty" value={student.faculty?.name_en} />
                <ReviewRow label="Campus" value={student.campus?.name_en} />
                <ReviewRow label="Shift" value={student.shift?.name_en} />
                <ReviewRow label="Batch" value={student.batch?.code ?? student.batch?.name_en} />
                <ReviewRow label="ID number" value={student.student_code} mono />
                <ReviewRow label="Issue date" value={formatIssueDate(student.issue_date)} />
              </dl>
              <p className="text-xs text-fg-muted">If any of this is wrong, contact the registration office before your card is printed.</p>
            </section>

            {done && (
              <p role="status" className="flex items-center gap-2 rounded-md bg-success-soft px-3 py-2 text-sm text-success-soft-fg">
                <CircleCheck size={16} aria-hidden="true" /> Photo uploaded successfully. You can now download your card.
              </p>
            )}

            {/* Download only the card as saved, not while a new photo is waiting to be uploaded. */}
            {student.photo_url && !file && <DownloadCard key={student.photo_url} student={student} credentials={credentials} onError={fail} />}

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
                <span className="text-xs text-fg-muted">
                  {shrinking
                    ? "Making your photo smaller…"
                    : file && shrunkFrom
                      ? `Resized from ${mb(shrunkFrom)} to ${mb(file.size)}`
                      : "Any photo; large ones are resized to under 2 MB"}
                </span>
                <input
                  id="photo"
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  disabled={shrinking}
                  onChange={(e) => {
                    void choose(e.target.files?.[0]);
                    e.target.value = ""; // choosing the same file again still triggers onChange
                  }}
                />
              </label>
              <ul className="mt-3 list-disc space-y-0.5 pl-5 text-xs text-fg-muted">
                <li>Face the camera, head and shoulders, plain light background.</li>
                <li>No sunglasses, hats or filters. Portrait (3:4) works best.</li>
              </ul>
            </div>

            {error && <p role="alert" className="text-sm text-danger">{error}</p>}

            <div className="flex gap-2">
              <Button type="button" variant="outline" leftIcon={LogOut} onClick={signOut}>
                Sign out
              </Button>
              <Button type="submit" className="flex-1" loading={busy} loadingText="Uploading…" disabled={!file || shrinking}>
                Upload photo
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}

/**
 * Prepares the card image as soon as the photo is known, so the click itself can open the phone's
 * share sheet (browsers only allow that straight from a tap).
 */
function DownloadCard({
  student,
  credentials,
  onError,
}: {
  student: PublicStudent;
  credentials: PortalCredentials;
  onError: (error: unknown) => void;
}) {
  const [card, setCard] = useState<PublicStudent | null>(null);
  const [png, setPng] = useState<Blob | null>(null);

  // Keyed by photo URL in the parent, so a new upload starts over with a fresh component.
  useEffect(() => {
    let cancelled = false;
    publicPhotoApi
      .photoDataUrl(credentials)
      .then((photo) => !cancelled && setCard({ ...student, photo_url: photo }))
      .catch((err) => !cancelled && onError(err));
    return () => {
      cancelled = true;
    };
  }, [student, credentials, onError]);

  const ready = useCallback((blob: Blob) => setPng(blob), []);

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        fullWidth
        leftIcon={Download}
        loading={!png}
        loadingText="Preparing your card…"
        onClick={() => png && saveImage(png, `id-card-${student.student_code}.png`)}
      >
        Download ID card
      </Button>
      {card && !png && <CardImageRenderer card={card} onReady={ready} onError={onError} />}
    </>
  );
}

function mb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function ReviewRow({ label, value, mono }: { label: string; value: string | null | undefined; mono?: boolean }) {
  return (
    <>
      <dt className="text-fg-muted">{label}</dt>
      <dd className={mono ? "font-mono font-medium" : "font-medium"}>{value || "—"}</dd>
    </>
  );
}
