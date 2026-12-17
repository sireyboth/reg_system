"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Camera,
  Check,
  CircleCheck,
  Download,
  EyeOff,
  IdCard as IdCardIcon,
  Info,
  Lock,
  LogOut,
  Palette,
  Sun,
  TriangleExclamationPoint,
  Upload,
  User,
  X,
  type IconComponent,
} from "@/components/icons";
import { firstErrorMessage, PublicBottomBar, PublicCard, PublicPageHeader, PublicSteps, usePublicLang } from "@/components/public";
import { Badge, Button, Input, LoadingSpinner, PasswordInput, Skeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { portalSession, publicPhotoApi, type PortalCredentials, type PublicStudent } from "./api";
import { CardImageRenderer, saveImage } from "./card-image";
import { CardPreview } from "./card-preview";
import { formatCardId, formatIssueDate } from "./id-card";
import { PhotoError, shrinkPhoto } from "./shrink-photo";

/** Filled midnight button of the public pages, and its outline partner, at app size (48 px tall). */
const PRIMARY_BTN = "exam-active h-12 flex-1 rounded-2xl border-0 text-base font-semibold hover:opacity-95 disabled:opacity-50 disabled:shadow-none";
const OUTLINE_BTN = "h-12 flex-1 rounded-2xl text-base";

type Session = { student: PublicStudent; credentials: PortalCredentials };

/**
 * Student ID card portal (no accounts), laid out like a phone app: the student signs in with their
 * student ID and the shared password, checks their card, uploads a photo and saves the card as an
 * image on their phone. Khmer or English, from the switch in the app bar (usePublicLang).
 */
export function PhotoUploadView() {
  const [session, setSession] = useState<Session | null>(null);
  const [resuming, setResuming] = useState(true);

  // Signed in already (on /login, or before a refresh): open the card straight away.
  useEffect(() => {
    const saved = portalSession.load();
    (saved ? publicPhotoApi.login(saved) : Promise.resolve(null))
      .then((student) => {
        if (student && saved) setSession({ student, credentials: saved });
      })
      .catch(() => portalSession.clear())
      .finally(() => setResuming(false));
  }, []);

  function signOut() {
    portalSession.clear();
    setSession(null);
    window.scrollTo({ top: 0 });
  }

  if (resuming) return <PortalSkeleton />;
  if (!session) return <SignIn onSignedIn={setSession} />;
  return <CardPortal initial={session.student} credentials={session.credentials} onSignOut={signOut} />;
}

/* ───────────────────────────── Sign in ───────────────────────────── */

/** Phone: hero, then the form. Computer: hero + "how it works" on the left, form on the right. */
function SignIn({ onSignedIn }: { onSignedIn: (session: Session) => void }) {
  const { t } = usePublicLang();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const attempt = { student_code: code.trim(), password };
    try {
      const student = await publicPhotoApi.login(attempt);
      portalSession.save(attempt);
      onSignedIn({ student, credentials: attempt }); // this screen closes, so busy is not reset
    } catch (err) {
      setError(firstErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <div className="public-wide lg:grid lg:min-h-[calc(100dvh-16rem)] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-center lg:gap-16">
      <div>
        <PublicPageHeader
          icon={IdCardIcon}
          title={t("Your student ID card", "កាតនិស្សិតរបស់អ្នក")}
          description={t(
            "Sign in with your student ID, check your card, add a clear photo, then download your card.",
            "ចូលដោយអត្តលេខនិស្សិត ពិនិត្យកាតរបស់អ្នក បញ្ចូលរូបថតច្បាស់មួយ រួចទាញយកកាតរបស់អ្នក។",
          )}
        />
        <PublicSteps
          steps={[
            { icon: Lock, text: t("Sign in with your student ID", "ចូលដោយអត្តលេខនិស្សិត") },
            { icon: Camera, text: t("Add a clear photo of your face", "បញ្ចូលរូបថតមុខច្បាស់មួយ") },
            { icon: Download, text: t("Download your ID card", "ទាញយកកាតនិស្សិតរបស់អ្នក") },
          ]}
        />
      </div>

      <PublicCard className="exam-rise lg:p-8">
        <div className="mb-5">
          <h2 className="text-lg font-bold">{t("Sign in", "ចូល")}</h2>
          <p className="mt-0.5 text-sm text-fg-muted">{t("Use your student ID and the password you were given.", "ប្រើអត្តលេខនិស្សិត និងពាក្យសម្ងាត់ដែលអ្នកបានទទួល។")}</p>
        </div>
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
          <PasswordInput
            label={t("Password", "ពាក្យសម្ងាត់")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
          />
          {error && <Notice tone="danger" role="alert">{error}</Notice>}
          <Button
            type="submit"
            size="lg"
            fullWidth
            className={PRIMARY_BTN}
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
      </PublicCard>
    </div>
  );
}

/* ───────────────────────────── Signed in ───────────────────────────── */

/**
 * Phone: student header with progress, card, photo, details; main actions in the bottom bar.
 * Computer: header, card and actions in a sticky side column; photo and details fill the rest.
 */
function CardPortal({ initial, credentials, onSignOut }: { initial: PublicStudent; credentials: PortalCredentials; onSignOut: () => void }) {
  const { t } = usePublicLang();
  const [student, setStudent] = useState(initial);
  const [file, setFile] = useState<File | null>(null);
  const [shrinking, setShrinking] = useState(false);
  const [shrunkFrom, setShrunkFrom] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The card image for download, remembered with the photo it was made from (stale after an upload).
  const [cardImage, setCardImage] = useState<{ photo: string; png: Blob } | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const fail = useCallback((err: unknown) => setError(firstErrorMessage(err)), []);
  const onCardReady = useCallback((photo: string, png: Blob) => setCardImage({ photo, png }), []);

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

  async function upload(e: FormEvent) {
    e.preventDefault();
    if (uploading || !file) return;
    setUploading(true);
    setError(null);
    try {
      setStudent(await publicPhotoApi.upload(credentials, file));
      setFile(null);
      setShrunkFrom(null);
      setDone(true);
    } catch (err) {
      fail(err);
    } finally {
      setUploading(false);
    }
  }

  function discard() {
    setFile(null);
    setShrunkFrom(null);
    setError(null);
  }

  const openPicker = () => picker.current?.click();

  // Only a valid card, as saved (not while a new photo waits to be uploaded), can be downloaded.
  const canDownload = student.card_valid && !!student.photo_url;
  const png = canDownload && cardImage?.photo === student.photo_url ? cardImage.png : null;

  // The one or two main actions for where the student is: upload the chosen photo, download the
  // card, or choose a photo. Shown in the bottom bar (phone) and under the card (computer).
  const actions = file ? (
    <>
      <Button type="button" variant="outline" size="lg" leftIcon={X} className={OUTLINE_BTN} onClick={discard} disabled={uploading}>
        {t("Cancel", "បោះបង់")}
      </Button>
      <Button
        type="submit"
        form="photo-form"
        size="lg"
        leftIcon={Upload}
        className={cn(PRIMARY_BTN, "flex-[2]")}
        loading={uploading}
        loadingText={t("Uploading…", "កំពុងបញ្ចូល…")}
      >
        {t("Upload photo", "បញ្ចូលរូបថត")}
      </Button>
    </>
  ) : canDownload ? (
    <>
      <Button type="button" variant="outline" size="lg" leftIcon={Camera} className={OUTLINE_BTN} onClick={openPicker} loading={shrinking}>
        {t("New photo", "រូបថតថ្មី")}
      </Button>
      <Button
        type="button"
        size="lg"
        leftIcon={Download}
        className={cn(PRIMARY_BTN, "flex-[2]")}
        loading={!png}
        loadingText={t("Preparing…", "កំពុងរៀបចំ…")}
        onClick={() => png && void saveImage(png, `id-card-${student.student_code}.png`)}
      >
        {t("Download card", "ទាញយកកាត")}
      </Button>
    </>
  ) : (
    <Button
      type="button"
      size="lg"
      leftIcon={Camera}
      className={PRIMARY_BTN}
      onClick={openPicker}
      loading={shrinking}
      loadingText={t("Preparing photo…", "កំពុងរៀបចំរូបថត…")}
    >
      {student.photo_url ? t("Choose a new photo", "ជ្រើសរើសរូបថតថ្មី") : t("Add your photo", "បញ្ចូលរូបថតរបស់អ្នក")}
    </Button>
  );

  return (
    <div className="public-wide flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)] lg:items-start lg:gap-10">
      <aside className="space-y-4 lg:sticky lg:top-20">
        <StudentHeader student={student} photo={preview ?? student.photo_url} hasNewPhoto={!!file} onSignOut={onSignOut} />

        <section className="public-card exam-rise p-3 sm:p-4" aria-labelledby="card-heading">
          <div className="mb-3 flex items-center justify-between gap-2 px-1">
            <h2 id="card-heading" className="font-bold">
              {t("Your ID card", "កាតនិស្សិតរបស់អ្នក")}
            </h2>
            {file ? (
              <Badge tone="warning" dot>
                {t("Preview, not uploaded", "មើលជាមុន មិនទាន់បញ្ចូល")}
              </Badge>
            ) : (
              <Badge tone={student.card_valid ? "success" : "danger"} dot>
                {student.card_valid ? t("Valid", "មានសុពលភាព") : t("Not valid", "មិនមានសុពលភាព")}
              </Badge>
            )}
          </div>
          {/* Live preview: the chosen photo appears on the card before it is uploaded. */}
          <div className="rounded-2xl bg-surface-muted p-2.5">
            <CardPreview card={{ ...student, photo_url: preview ?? student.photo_url }} maxScale={2} invalidLabel={t("Not valid", "មិនមានសុពលភាព")} />
          </div>
        </section>

        <div className="hidden gap-3 lg:flex">{actions}</div>
      </aside>

      <div className="min-w-0 space-y-4">
        {/* A dropped-out, deferred... student's card is not valid (decided by the server). */}
        {!student.card_valid && (
          <Notice tone="danger" icon={TriangleExclamationPoint} role="status">
            <span className="font-semibold">{t("Your ID card is not valid this semester.", "កាតនិស្សិតរបស់អ្នកមិនមានសុពលភាពសម្រាប់ឆមាសនេះទេ។")}</span>{" "}
            {t(
              "Only students who are studying this semester get a card. If you have dropped out or deferred, please contact the registration office to re-enroll.",
              "មានតែនិស្សិតដែលកំពុងសិក្សាក្នុងឆមាសនេះប៉ុណ្ណោះទើបទទួលបានកាត។ ប្រសិនបើអ្នកបានបោះបង់ ឬពន្យារការសិក្សា សូមទាក់ទងការិយាល័យចុះឈ្មោះ ដើម្បីចុះឈ្មោះឡើងវិញ។",
            )}
          </Notice>
        )}

        <section className="public-card exam-rise p-5 sm:p-6" aria-labelledby="photo-heading">
          <form id="photo-form" onSubmit={upload}>
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 id="photo-heading" className="text-lg font-bold">
                  {t("Your photo", "រូបថតរបស់អ្នក")}
                </h2>
                <p className="mt-0.5 text-sm text-fg-muted">
                  {student.photo_url
                    ? t("Your card has a photo. You can replace it.", "កាតរបស់អ្នកមានរូបថតហើយ។ អ្នកអាចប្តូរវាបាន។")
                    : t("Your card needs a photo before it can be printed.", "កាតរបស់អ្នកត្រូវការរូបថត មុនពេលបោះពុម្ព។")}
                </p>
              </div>
              <Badge tone={student.photo_url ? "success" : "warning"} dot className="shrink-0">
                {student.photo_url ? t("Added", "មានរួច") : t("Missing", "មិនទាន់មាន")}
              </Badge>
            </div>

            {done && (
              <Notice tone="success" icon={CircleCheck} role="status" className="mb-4">
                {student.card_valid
                  ? t("Your photo was uploaded. You can now download your card.", "រូបថតរបស់អ្នកត្រូវបានបញ្ចូលរួចរាល់។ ឥឡូវអ្នកអាចទាញយកកាតរបស់អ្នកបាន។")
                  : t("Your photo was uploaded.", "រូបថតរបស់អ្នកត្រូវបានបញ្ចូលរួចរាល់។")}
              </Notice>
            )}

            {file && preview ? (
              <div className="flex items-center gap-4 rounded-2xl border border-border bg-surface-muted/60 p-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
                <img src={preview} alt={t("Your selected photo", "រូបថតដែលអ្នកបានជ្រើសរើស")} className="h-24 w-[72px] shrink-0 rounded-xl object-cover shadow-md ring-2 ring-surface" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-warning-soft-fg">{t("Ready to upload", "រួចរាល់សម្រាប់បញ្ចូល")}</p>
                  <p className="mt-0.5 truncate font-semibold">{file.name}</p>
                  <p className="text-sm text-fg-muted">
                    {shrunkFrom
                      ? t(`Resized from ${mb(shrunkFrom)} to ${mb(file.size)}`, `បានបង្រួមពី ${mb(shrunkFrom)} មក ${mb(file.size)}`)
                      : mb(file.size)}
                  </p>
                  <button type="button" onClick={openPicker} disabled={uploading} className="mt-1 text-sm font-semibold text-primary hover:underline disabled:opacity-50">
                    {t("Choose another photo", "ជ្រើសរើសរូបថតផ្សេង")}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={openPicker}
                disabled={shrinking}
                className="group flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-primary/30 bg-primary-soft/40 px-5 py-7 text-center transition-colors hover:border-primary/60 hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 disabled:cursor-wait"
              >
                <span className="public-icon mb-1 size-14 rounded-2xl transition-transform group-hover:scale-105">
                  {shrinking ? <LoadingSpinner size={24} label={null} /> : <Camera size={24} aria-hidden="true" />}
                </span>
                <span className="text-base font-semibold">
                  {shrinking
                    ? t("Making your photo smaller…", "កំពុងបង្រួមរូបថតរបស់អ្នក…")
                    : student.photo_url
                      ? t("Choose a new photo", "ជ្រើសរើសរូបថតថ្មី")
                      : t("Take or choose a photo", "ថត ឬជ្រើសរើសរូបថត")}
                </span>
                <span className="text-sm text-fg-muted">
                  {t("Any photo; large ones are resized for you · portrait (3:4) works best", "រូបថតណាក៏បាន រូបធំនឹងត្រូវបង្រួមដោយស្វ័យប្រវត្តិ · រូបបញ្ឈរ (3:4) ល្អបំផុត")}
                </span>
              </button>
            )}

            <input
              ref={picker}
              id="photo"
              type="file"
              accept="image/*"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              disabled={shrinking || uploading}
              onChange={(e) => {
                void choose(e.target.files?.[0]);
                e.target.value = ""; // choosing the same file again still triggers onChange
              }}
            />

            {error && (
              <Notice tone="danger" role="alert" className="mt-4">
                {error}
              </Notice>
            )}

            <h3 className="mt-5 mb-2.5 text-xs font-semibold uppercase tracking-wide text-fg-muted">{t("For a good photo", "សម្រាប់រូបថតល្អ")}</h3>
            <ul className="grid grid-cols-2 gap-2">
              <Tip icon={User}>{t("Face the camera, head and shoulders", "បែរមុខចំកាមេរ៉ា ឃើញក្បាល និងស្មា")}</Tip>
              <Tip icon={Palette}>{t("Plain, light background", "ផ្ទៃខាងក្រោយពណ៌ស្រាល និងសាមញ្ញ")}</Tip>
              <Tip icon={EyeOff}>{t("No sunglasses, hats or filters", "គ្មានវ៉ែនតាខ្មៅ មួក ឬតម្រងរូបភាព")}</Tip>
              <Tip icon={Sun}>{t("Good light, sharp, not blurry", "ពន្លឺល្អ ច្បាស់ មិនព្រិល")}</Tip>
            </ul>
          </form>
        </section>

        <CardDetails student={student} />
      </div>

      {canDownload && !png && <CardImagePreparer key={student.photo_url} student={student} credentials={credentials} onReady={onCardReady} onError={fail} />}

      {/* Main actions under the thumb, like a phone app. */}
      <PublicBottomBar phoneOnly>{actions}</PublicBottomBar>
    </div>
  );
}

/**
 * Midnight header: photo, names, ID and sign out, with the three steps underneath
 * (signed in → photo → download), so the student always sees what is left to do.
 */
function StudentHeader({
  student,
  photo,
  hasNewPhoto,
  onSignOut,
}: {
  student: PublicStudent;
  photo: string | null;
  hasNewPhoto: boolean;
  onSignOut: () => void;
}) {
  const { t } = usePublicLang();
  const photoSaved = !!student.photo_url && !hasNewPhoto;
  const steps: { label: string; state: StepState }[] = [
    { label: t("Signed in", "បានចូល"), state: "done" },
    { label: t("Photo", "រូបថត"), state: photoSaved ? "done" : "current" },
    { label: t("Download", "ទាញយក"), state: !student.card_valid ? "locked" : photoSaved ? "current" : "next" },
  ];

  // Same midnight panel and gold hairline as the seat tile on the exam pages (--exam-grad, --wu-gold-bright).
  return (
    <section
      className="exam-rise rounded-3xl bg-(image:--exam-grad) p-5 text-white shadow-(--exam-glow) ring-1 ring-(--wu-gold-bright)/30 ring-inset"
      aria-labelledby="portal-heading"
    >
      <div className="flex items-start gap-4">
        <span className="grid h-[76px] w-[57px] shrink-0 place-items-center overflow-hidden rounded-xl bg-white/10 ring-2 ring-(--wu-gold-bright)/40">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- student photo or local blob preview
            <img src={photo} alt="" className="size-full object-cover" />
          ) : (
            <User size={26} className="public-gold" aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <h1 id="portal-heading" className="public-gold text-xs font-semibold uppercase tracking-[0.14em]">
            {t("Student ID card", "កាតនិស្សិត")}
          </h1>
          <p className="mt-1 truncate text-xl leading-tight font-bold">{student.name_en}</p>
          {student.name_kh && <p className="truncate text-sm text-white/75">{student.name_kh}</p>}
          <p className="mt-1 font-mono text-sm tracking-wider text-white/85 tabular-nums">{formatCardId(student.student_code)}</p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          aria-label={t("Sign out", "ចាកចេញ")}
          title={t("Sign out", "ចាកចេញ")}
          className="grid size-10 shrink-0 place-items-center rounded-full bg-white/10 text-white/90 transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <LogOut size={18} aria-hidden="true" />
        </button>
      </div>

      <ol className="mt-5 grid grid-cols-3 gap-2" aria-label={t("Your progress", "វឌ្ឍនភាពរបស់អ្នក")}>
        {steps.map((step) => (
          <li key={step.label} aria-current={step.state === "current" ? "step" : undefined}>
            <span
              aria-hidden="true"
              className={cn(
                "block h-1 rounded-full",
                step.state === "done" && "bg-(--wu-gold-bright)",
                step.state === "current" && "bg-white/70",
                (step.state === "next" || step.state === "locked") && "bg-white/15",
              )}
            />
            <span
              className={cn(
                "mt-2 flex items-center gap-1 text-xs",
                step.state === "done" && "text-white/90",
                step.state === "current" && "font-semibold text-white",
                (step.state === "next" || step.state === "locked") && "text-white/55",
              )}
            >
              {step.state === "done" && <Check size={12} strokeWidth={3} className="public-gold" aria-hidden="true" />}
              {step.state === "locked" && <Lock size={12} aria-hidden="true" />}
              <span className="truncate">{step.label}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

type StepState = "done" | "current" | "next" | "locked";

/** What is printed on the card, as a settings-style list, with who to contact if something is wrong. */
function CardDetails({ student }: { student: PublicStudent }) {
  const { t } = usePublicLang();
  return (
    <section className="public-card exam-rise overflow-hidden p-0" aria-labelledby="details-heading">
      <h2 id="details-heading" className="border-b border-border px-5 py-4 text-lg font-bold">
        {t("Card details", "ព័ត៌មានលើកាត")}
      </h2>
      <dl className="divide-y divide-border">
        <Row label={t("Name (English)", "ឈ្មោះ (អង់គ្លេស)")}>{student.name_en}</Row>
        <Row label={t("Name (Khmer)", "ឈ្មោះ (ខ្មែរ)")}>{student.name_kh}</Row>
        <Row label={t("ID number", "អត្តលេខ")}>
          <span className="font-mono tracking-wide tabular-nums">{formatCardId(student.student_code)}</span>
        </Row>
        <Row label={t("Major", "ជំនាញ")}>{student.major?.name_en}</Row>
        <Row label={t("Faculty", "មហាវិទ្យាល័យ")}>{student.faculty?.name_en}</Row>
        <Row label={t("Campus", "សាខា")}>{student.campus?.name_en}</Row>
        <Row label={t("Shift", "វេនសិក្សា")}>{student.shift?.name_en}</Row>
        <Row label={t("Batch", "ជំនាន់")}>{student.batch?.code ?? student.batch?.name_en}</Row>
        <Row label={t("Issue date", "ថ្ងៃចេញកាត")}>{formatIssueDate(student.issue_date)}</Row>
      </dl>
      <p className="flex items-start gap-2 border-t border-border bg-surface-muted/60 px-5 py-3.5 text-sm text-fg-muted">
        <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        {t(
          "Something wrong? Contact the registration office before your card is printed.",
          "មានព័ត៌មានខុស? សូមទាក់ទងការិយាល័យចុះឈ្មោះ មុនពេលកាតត្រូវបានបោះពុម្ព។",
        )}
      </p>
    </section>
  );
}

/**
 * Prepares the card image as soon as the photo is known, so the tap on "Download" itself can open the
 * phone's share sheet (browsers only allow that straight from a tap). Keyed by photo URL in the
 * parent, so a new upload starts over.
 */
function CardImagePreparer({
  student,
  credentials,
  onReady,
  onError,
}: {
  student: PublicStudent;
  credentials: PortalCredentials;
  onReady: (photo: string, png: Blob) => void;
  onError: (error: unknown) => void;
}) {
  const [card, setCard] = useState<PublicStudent | null>(null);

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

  const photo = student.photo_url ?? "";
  const ready = useCallback((png: Blob) => onReady(photo, png), [onReady, photo]);

  return card ? <CardImageRenderer card={card} onReady={ready} onError={onError} /> : null;
}

/* ───────────────────────────── Small pieces ───────────────────────────── */

function PortalSkeleton() {
  const { t } = usePublicLang();
  return (
    <div className="space-y-4" aria-busy="true" aria-label={t("Loading your card…", "កំពុងផ្ទុកកាតរបស់អ្នក…")}>
      <Skeleton className="h-44 w-full rounded-3xl" />
      <Skeleton className="aspect-[85.6/54] w-full rounded-3xl" />
      <Skeleton className="h-64 w-full rounded-3xl" />
    </div>
  );
}

function Notice({
  tone,
  icon: NoticeIcon,
  role,
  className,
  children,
}: {
  tone: "danger" | "success";
  icon?: IconComponent;
  role: "alert" | "status";
  className?: string;
  children: ReactNode;
}) {
  return (
    <p
      role={role}
      className={cn(
        "flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm",
        tone === "danger" ? "bg-danger-soft text-danger-soft-fg" : "bg-success-soft font-medium text-success-soft-fg",
        className,
      )}
    >
      {NoticeIcon && <NoticeIcon size={18} className="mt-0.5 shrink-0" aria-hidden="true" />}
      <span>{children}</span>
    </p>
  );
}

function Tip({ icon: TipIcon, children }: { icon: IconComponent; children: ReactNode }) {
  return (
    <li className="public-tile flex items-start gap-2.5 p-3 text-sm leading-snug">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-success-soft text-success-soft-fg">
        <TipIcon size={15} aria-hidden="true" />
      </span>
      {children}
    </li>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 py-3 text-sm">
      <dt className="shrink-0 text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-right font-medium break-words">{children || "—"}</dd>
    </div>
  );
}

function mb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
