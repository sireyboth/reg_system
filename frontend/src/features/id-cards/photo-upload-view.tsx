"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Camera, Check, CircleCheck, Download, IdCard as IdCardIcon, LogOut, TriangleExclamationPoint, Upload } from "@/components/icons";
import { firstErrorMessage, PublicCard, PublicPageHeader, usePublicLang } from "@/components/public";
import { Button, Input, PasswordInput } from "@/components/ui";
import { cn } from "@/lib/cn";
import { portalSession, publicPhotoApi, type PortalCredentials, type PublicStudent } from "./api";
import { CardImageRenderer, saveImage } from "./card-image";
import { formatIssueDate, IdCard } from "./id-card";
import { PhotoError, shrinkPhoto } from "./shrink-photo";

/**
 * Student ID card portal (no accounts): the student signs in with their student ID and the shared
 * password, checks their card, uploads a photo and saves the card as an image on their phone.
 * Khmer or English, from the switch in the app bar (usePublicLang).
 */
export function PhotoUploadView() {
  const { t } = usePublicLang();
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

  const fail = useCallback((err: unknown) => setError(firstErrorMessage(err)), []);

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
    if (picked.type && !picked.type.startsWith("image/")) return setError(t("Please choose a photo (JPG or PNG).", "សូមជ្រើសរើសរូបថត (JPG ឬ PNG)។"));
    setShrinking(true);
    try {
      const ready = await shrinkPhoto(picked);
      setFile(ready);
      if (ready !== picked) setShrunkFrom(picked.size);
    } catch (err) {
      setFile(null);
      setError(
        err instanceof PhotoError
          ? err.message
          : t("This photo could not be opened. Please choose a JPG or PNG image.", "មិនអាចបើករូបថតនេះបានទេ។ សូមជ្រើសរើសរូបភាព JPG ឬ PNG។"),
      );
    } finally {
      setShrinking(false);
    }
  }

  const signedIn = Boolean(student && credentials);

  return (
    <div>
      <PublicPageHeader
        icon={IdCardIcon}
        title={t("Your student ID card", "កាតនិស្សិតរបស់អ្នក")}
        description={t(
          "Sign in with your student ID, check your card, add a clear photo, then download your card.",
          "ចូលដោយអត្តលេខនិស្សិត ពិនិត្យកាតរបស់អ្នក បញ្ចូលរូបថតច្បាស់មួយ រួចទាញយកកាតរបស់អ្នក។",
        )}
      />

      <Steps current={signedIn ? 2 : 1} />

      <PublicCard className="exam-rise">
        {resuming ? (
          <p className="py-6 text-center text-sm text-fg-muted">{t("Loading your card…", "កំពុងផ្ទុកកាតរបស់អ្នក…")}</p>
        ) : !student || !credentials ? (
          <form onSubmit={signIn} className="space-y-4">
            <Input
              label={t("Student ID", "អត្តលេខនិស្សិត")}
              placeholder="e.g. ST0001"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              autoFocus
              autoComplete="username"
              autoCapitalize="characters"
            />
            <PasswordInput label={t("Password", "ពាក្យសម្ងាត់")} value={password} onChange={(e) => setPassword(e.target.value)} required />
            {error && (
              <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-3 text-sm text-danger-soft-fg">
                {error}
              </p>
            )}
            <Button
              type="submit"
              size="lg"
              fullWidth
              className="exam-active h-12 rounded-2xl border-0 text-base font-semibold hover:opacity-95 disabled:opacity-50 disabled:shadow-none"
              loading={busy}
              loadingText={t("Signing in…", "កំពុងចូល…")}
              disabled={!code.trim() || !password}
            >
              {t("Sign in", "ចូល")}
            </Button>
            <p className="text-center text-sm text-fg-muted">
              {t("Your student ID is on your registration papers.", "អត្តលេខនិស្សិតមាននៅលើឯកសារចុះឈ្មោះរបស់អ្នក។")}
            </p>
          </form>
        ) : (
          <form onSubmit={upload} className="space-y-6">
            <section aria-labelledby="review-heading" className="space-y-3">
              <h2 id="review-heading" className="font-bold">
                {t("Check your ID card", "ពិនិត្យកាតនិស្សិតរបស់អ្នក")}
              </h2>
              {/* Live preview: the chosen photo appears on the card before it is uploaded. */}
              <div className="-mx-1 flex justify-center overflow-x-auto rounded-2xl bg-surface-muted px-1 py-4">
                <IdCard card={{ ...student, photo_url: preview ?? student.photo_url }} />
              </div>
              <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border text-sm">
                <ReviewRow label={t("Name (English)", "ឈ្មោះ (អង់គ្លេស)")} value={student.name_en} />
                <ReviewRow label={t("Name (Khmer)", "ឈ្មោះ (ខ្មែរ)")} value={student.name_kh} />
                <ReviewRow label={t("Major", "ជំនាញ")} value={student.major?.name_en} />
                <ReviewRow label={t("Faculty", "មហាវិទ្យាល័យ")} value={student.faculty?.name_en} />
                <ReviewRow label={t("Campus", "សាខា")} value={student.campus?.name_en} />
                <ReviewRow label={t("Shift", "វេនសិក្សា")} value={student.shift?.name_en} />
                <ReviewRow label={t("Batch", "ជំនាន់")} value={student.batch?.code ?? student.batch?.name_en} />
                <ReviewRow label={t("ID number", "អត្តលេខ")} value={student.student_code} mono />
                <ReviewRow label={t("Issue date", "ថ្ងៃចេញកាត")} value={formatIssueDate(student.issue_date)} />
              </dl>
              <p className="text-sm text-fg-muted">
                {t(
                  "Something wrong? Contact the registration office before your card is printed.",
                  "មានព័ត៌មានខុស? សូមទាក់ទងការិយាល័យចុះឈ្មោះ មុនពេលកាតត្រូវបានបោះពុម្ព។",
                )}
              </p>
            </section>

            {/* A dropped-out, deferred... student's card is not valid (decided by the server). */}
            {!student.card_valid && (
              <p role="status" className="flex items-start gap-2.5 rounded-xl bg-danger-soft px-3.5 py-3 text-sm text-danger-soft-fg">
                <TriangleExclamationPoint size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  <span className="font-semibold">{t("Your ID card is not valid this semester.", "កាតនិស្សិតរបស់អ្នកមិនមានសុពលភាពសម្រាប់ឆមាសនេះទេ។")}</span>{" "}
                  {t(
                    "Only students who are studying this semester get a card. If you have dropped out or deferred, please contact the registration office to re-enroll.",
                    "មានតែនិស្សិតដែលកំពុងសិក្សាក្នុងឆមាសនេះប៉ុណ្ណោះទើបទទួលបានកាត។ ប្រសិនបើអ្នកបានបោះបង់ ឬពន្យារការសិក្សា សូមទាក់ទងការិយាល័យចុះឈ្មោះ ដើម្បីចុះឈ្មោះឡើងវិញ។",
                  )}
                </span>
              </p>
            )}

            {done && (
              <p role="status" className="flex items-center gap-2.5 rounded-xl bg-success-soft px-3.5 py-3 text-sm font-medium text-success-soft-fg">
                <CircleCheck size={18} aria-hidden="true" />{" "}
                {student.card_valid
                  ? t("Your photo was uploaded. You can now download your card.", "រូបថតរបស់អ្នកត្រូវបានបញ្ចូលរួចរាល់។ ឥឡូវអ្នកអាចទាញយកកាតរបស់អ្នកបាន។")
                  : t("Your photo was uploaded.", "រូបថតរបស់អ្នកត្រូវបានបញ្ចូលរួចរាល់។")}
              </p>
            )}

            {/* Download only a valid card as saved, not while a new photo is waiting to be uploaded. */}
            {student.card_valid && student.photo_url && !file && <DownloadCard key={student.photo_url} student={student} credentials={credentials} onError={fail} />}

            <section aria-labelledby="photo-heading" className="space-y-3">
              <h2 id="photo-heading" className="font-bold">
                {t("Your photo", "រូបថតរបស់អ្នក")}
              </h2>
              <label
                htmlFor="photo"
                className="group flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-primary/30 bg-primary-soft/40 p-6 text-center transition-colors focus-within:ring-4 focus-within:ring-primary/20 hover:border-primary/60 hover:bg-primary-soft"
              >
                {preview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                  <img src={preview} alt={t("Your selected photo", "រូបថតដែលអ្នកបានជ្រើសរើស")} className="h-48 w-36 rounded-xl object-cover shadow-lg ring-4 ring-surface" />
                ) : (
                  <span className="public-icon mb-1 size-14 rounded-2xl transition-transform group-hover:scale-105">
                    <Camera size={24} aria-hidden="true" />
                  </span>
                )}
                <span className="text-base font-semibold">
                  {file
                    ? file.name
                    : student.photo_url
                      ? t("Choose a new photo", "ជ្រើសរើសរូបថតថ្មី")
                      : t("Tap to choose a photo", "ចុចដើម្បីជ្រើសរើសរូបថត")}
                </span>
                <span className="text-sm text-fg-muted">
                  {shrinking
                    ? t("Making your photo smaller…", "កំពុងបង្រួមរូបថតរបស់អ្នក…")
                    : file && shrunkFrom
                      ? t(`Resized from ${mb(shrunkFrom)} to ${mb(file.size)}`, `បានបង្រួមពី ${mb(shrunkFrom)} មក ${mb(file.size)}`)
                      : t("Any photo; large ones are resized for you · portrait (3:4) works best", "រូបថតណាក៏បាន រូបធំនឹងត្រូវបង្រួមដោយស្វ័យប្រវត្តិ · រូបបញ្ឈរ (3:4) ល្អបំផុត")}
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
              <ul className="grid gap-2 text-sm text-fg-muted sm:grid-cols-2">
                <Tip>{t("Face the camera, head and shoulders", "បែរមុខចំកាមេរ៉ា ឃើញក្បាល និងស្មា")}</Tip>
                <Tip>{t("Plain, light background", "ផ្ទៃខាងក្រោយពណ៌ស្រាល និងសាមញ្ញ")}</Tip>
                <Tip>{t("No sunglasses, hats or filters", "គ្មានវ៉ែនតាខ្មៅ មួក ឬតម្រងរូបភាព")}</Tip>
                <Tip>{t("Good light, sharp, not blurry", "ពន្លឺល្អ ច្បាស់ មិនព្រិល")}</Tip>
              </ul>
            </section>

            {error && (
              <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-3 text-sm text-danger-soft-fg">
                {error}
              </p>
            )}

            <div className="flex gap-2">
              <Button type="button" variant="outline" size="lg" leftIcon={LogOut} className="h-12 rounded-2xl" onClick={signOut}>
                {t("Sign out", "ចាកចេញ")}
              </Button>
              <Button
                type="submit"
                size="lg"
                leftIcon={Upload}
                className="exam-active h-12 flex-1 rounded-2xl border-0 text-base font-semibold hover:opacity-95 disabled:opacity-50 disabled:shadow-none"
                loading={busy}
                loadingText={t("Uploading…", "កំពុងបញ្ចូល…")}
                disabled={!file || shrinking}
              >
                {t("Upload photo", "បញ្ចូលរូបថត")}
              </Button>
            </div>
          </form>
        )}
      </PublicCard>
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
  const { t } = usePublicLang();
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
        size="lg"
        fullWidth
        leftIcon={Download}
        className="h-12 rounded-2xl text-base font-semibold"
        loading={!png}
        loadingText={t("Preparing your card…", "កំពុងរៀបចំកាតរបស់អ្នក…")}
        onClick={() => png && saveImage(png, `id-card-${student.student_code}.png`)}
      >
        {t("Download ID card", "ទាញយកកាតនិស្សិត")}
      </Button>
      {card && !png && <CardImageRenderer card={card} onReady={ready} onError={onError} />}
    </>
  );
}

function mb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** "1 Sign in → 2 Add your photo" progress at the top. */
function Steps({ current }: { current: 1 | 2 }) {
  const { t } = usePublicLang();
  const steps = [t("Sign in", "ចូល"), t("Add your photo", "បញ្ចូលរូបថត")];
  return (
    <ol className="mb-5 flex items-center justify-center gap-3 text-sm">
      {steps.map((label, i) => {
        const n = i + 1;
        const state = n < current ? "done" : n === current ? "current" : "next";
        return (
          <li key={label} className="flex items-center gap-3">
            {i > 0 && <span aria-hidden="true" className={cn("h-px w-8", state === "next" ? "bg-border-strong" : "bg-primary")} />}
            <span className="flex items-center gap-2" aria-current={state === "current" ? "step" : undefined}>
              <span
                className={cn(
                  "grid size-7 place-items-center rounded-full text-xs font-bold",
                  state === "next" ? "border border-border-strong text-fg-muted" : "exam-active",
                )}
              >
                {state === "done" ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : n}
              </span>
              <span className={state === "next" ? "text-fg-muted" : "font-semibold"}>{label}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Tip({ children }: { children: ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <CircleCheck size={14} className="shrink-0 text-success" aria-hidden="true" /> {children}
    </li>
  );
}

function ReviewRow({ label, value, mono }: { label: string; value: string | null | undefined; mono?: boolean }) {
  return (
    <div className="bg-surface px-3 py-2.5">
      <dt className="text-sm font-medium text-fg-muted">{label}</dt>
      <dd className={cn("mt-0.5 truncate font-semibold", mono && "font-mono tracking-wide")}>{value || "—"}</dd>
    </div>
  );
}
