"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  Camera,
  ChevronRight,
  Check,
  CircleCheck,
  Clock,
  Download,
  ListChecks,
  Lock,
  LogOut,
  RotateCcw,
  TriangleExclamationPoint,
  User,
  X,
  type IconComponent,
} from "@/components/icons";
import { firstErrorMessage, GLASS_CARD, GLASS_INPUT, KbachBackdrop, OfficeTelegramLink, PublicBottomBar, usePublicLang, LOGIN_BUTTON, SignedOutCard } from "@/components/public";
import { Button, Input, LoadingSpinner, PasswordInput, Skeleton } from "@/components/ui";
import { ApiError } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { checkPhoto, preloadPhotoCheck, prepareCardPhoto } from "./check-photo";
import { portalSession, publicPhotoApi, type PortalCredentials, type PublicStudent } from "./api";
import { CardImageRenderer, saveImage } from "./card-image";
import { CardPreview } from "./card-preview";
import { formatCardId } from "./id-card";
import { PhotoError } from "./shrink-photo";


type Session = { student: PublicStudent; credentials: PortalCredentials };

/** Name of the student portal, in both languages. */
const SYSTEM_NAME = { km: "ប្រព័ន្ធគ្រប់គ្រងកាតនិស្សិត", en: "Student ID Card System" };

/**
 * Student ID card portal (no accounts), laid out like a phone app on every screen size: the student
 * signs in with their student ID and the shared password, checks their card, uploads a photo and
 * saves the card as an image on their phone. Khmer or English, from the switch in the app bar.
 *
 * Kept short on purpose: nothing that is already printed on the card is repeated, and the site
 * footer is hidden (`public-no-footer`, globals.css) so the page ends with its own action bar.
 */
export function PhotoUploadView() {
  useNoZoom();
  const [session, setSession] = useState<Session | null>(null);
  const [resuming, setResuming] = useState(true);
  // Why the student is back on the sign-in screen (session ended, sign-in limit reached...).
  const [notice, setNotice] = useState<string | null>(null);
  const [left, setLeft] = useState(false);

  // Signed in already (on /login, or before a refresh): open the card straight away. The saved session
  // key continues that sign-in, so this does not use up one of the student's sign-ins.
  useEffect(() => {
    const saved = portalSession.load();
    (saved ? publicPhotoApi.login(saved) : Promise.resolve(null))
      .then((signed) => {
        if (!signed) return;
        portalSession.save(signed.credentials);
        setSession(signed);
      })
      .catch((err) => {
        portalSession.clear();
        if (saved) setNotice(firstErrorMessage(err)); // messages come in the student's language
      })
      .finally(() => setResuming(false));
  }, []);

  // Stable, so the card image (which depends on the error handler) is not prepared again on every render.
  const signOut = useCallback((reason?: string) => {
    portalSession.clear();
    setSession(null);
    setNotice(reason ?? null);
    setLeft(!reason); // no reason: the student chose to leave
    window.scrollTo({ top: 0 });
  }, []);

  if (resuming) return <PortalSkeleton />;
  if (left) return <SignedOutCard onSignIn={() => setLeft(false)} />;
  if (!session) return <SignIn notice={notice} onSignedIn={setSession} />;
  return <CardPortal initial={session.student} credentials={session.credentials} onSignOut={signOut} />;
}

/**
 * Keeps the page at its normal size, like an app. iPhones ignore the viewport's "no zoom" setting,
 * and a page zoomed in by a pinch can then be dragged left and right. So two-finger pinches are
 * cancelled here (Safari's gesture events, and multi-touch moves for other browsers). Single-finger
 * scrolling up and down is untouched; double-tap zoom is turned off in CSS (touch-action).
 */
function useNoZoom() {
  useEffect(() => {
    const cancel = (e: Event) => e.preventDefault();
    const cancelPinch = (e: TouchEvent) => {
      if (e.touches.length > 1) e.preventDefault();
    };
    const options = { passive: false } as const;
    document.addEventListener("gesturestart", cancel, options);
    document.addEventListener("gesturechange", cancel, options);
    document.addEventListener("touchmove", cancelPinch, options);
    return () => {
      document.removeEventListener("gesturestart", cancel);
      document.removeEventListener("gesturechange", cancel);
      document.removeEventListener("touchmove", cancelPinch);
    };
  }, []);
}

/* ───────────────────────────── Sign in ───────────────────────────── */

/** One short screen: what this is, two fields, one big button. */
function SignIn({ notice, onSignedIn }: { notice: string | null; onSignedIn: (session: Session) => void }) {
  const { t } = usePublicLang();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(notice);

  async function signIn(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const attempt = { student_code: code.trim(), password };
    try {
      const signed = await publicPhotoApi.login(attempt);
      portalSession.save(signed.credentials); // with the session key: a refresh does not count again
      onSignedIn(signed); // this screen closes, so busy is not reset
    } catch (err) {
      setError(firstErrorMessage(err, t));
      setBusy(false);
    }
  }

  return (
    // Centred on the screen, a frosted-glass card over the kbach backdrop (same look as /login).
    // `short:` (globals.css) tightens everything on short
    // screens — small phones, phones held sideways, short laptop windows — so it fits without scrolling.
    <div className="public-no-footer mx-auto flex min-h-[calc(100dvh-7.5rem-3px)] w-full max-w-md flex-col justify-center py-2">
      <KbachBackdrop />

      <div
        data-accent="wu"
        className={cn(GLASS_CARD, "sm:p-8 short:p-4")}
      >
        <div className="mb-6 text-center short:mb-3">
          <SystemLogo className="mx-auto mb-4 short:mb-2 tiny:hidden" />
          {/* The system name in the chosen language, with the other language underneath. */}
          <h1 className="text-[clamp(1.25rem,5.5vw,1.5rem)] leading-snug font-bold tracking-tight text-fg short:text-lg">{t(SYSTEM_NAME.en, SYSTEM_NAME.km)}</h1>
          <p className="mt-0.5 text-sm font-semibold text-(--wu-gold) short:text-xs">{t(SYSTEM_NAME.km, SYSTEM_NAME.en)}</p>
          <p className="mx-auto mt-3 max-w-xs text-sm text-fg-muted short:hidden">{t("Sign in to add your photo and download your card.", "ចូលដើម្បីបញ្ចូលរូបថត និងទាញយកកាតរបស់អ្នក។")}</p>
        </div>

        <form onSubmit={signIn} className="space-y-4 short:space-y-2.5">
          <Input
            label={t("Student ID", "អត្តលេខនិស្សិត")}
            placeholder="0022909"
            leftIcon={User}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            autoFocus
            autoComplete="username"
            autoCapitalize="characters"
            spellCheck={false}
            className={GLASS_INPUT}
          />
          <PasswordInput
            label={t("Password", "ពាក្យសម្ងាត់")}
            placeholder={t("Password", "ពាក្យសម្ងាត់")}
            leftIcon={Lock}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            className={GLASS_INPUT}
          />
          {error && (
            <Notice tone="danger" role="alert">
              {error}
            </Notice>
          )}
          <Button
            type="submit"
            size="lg"
            fullWidth
            className={LOGIN_BUTTON}
            loading={busy}
            loadingText={t("Signing in…", "កំពុងចូល…")}
            disabled={!code.trim() || !password}
          >
            {t("Sign in", "ចូល")}
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-fg-muted short:mt-2.5 tiny:hidden">{t("Your student ID is on your registration papers.", "អត្តលេខនិស្សិតមាននៅលើឯកសារចុះឈ្មោះរបស់អ្នក។")}</p>
        <OfficeContact className="mt-4 short:mt-2.5 short:flex-row short:flex-wrap short:text-xs" />
      </div>
    </div>
  );
}

/* ───────────────────────────── Signed in ───────────────────────────── */

/**
 * The signed-in screen, on one screen without scrolling.
 * Phone and tablet: name, card, upload, photo rules, contact; Download and Log out in the bottom bar.
 * Laptop: the card on the left; everything else, buttons included, in a column on the right.
 */
function CardPortal({ initial, credentials, onSignOut }: { initial: PublicStudent; credentials: PortalCredentials; onSignOut: (reason?: string) => void }) {
  const { t, lang } = usePublicLang();
  const [student, setStudent] = useState(initial);
  const [file, setFile] = useState<File | null>(null);
  const [shrinking, setShrinking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<{ title?: string; message: string } | null>(null);
  // The card image for download, remembered with the photo it was made from (stale after an upload).
  const [cardImage, setCardImage] = useState<{ photo: string; png: Blob } | null>(null);

  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  // Depends on the language, not on `t` (a new function every render): CardImagePreparer reloads when it changes.
  const fail = useCallback(
    (err: unknown) => {
      const message = firstErrorMessage(err, (en, km) => (lang === "km" ? km : en));
      // 401: the session ended (signed in again on another phone): back to sign-in, saying why.
      if (err instanceof ApiError && err.status === 401) return onSignOut(message);
      setError({ message });
    },
    [lang, onSignOut],
  );
  // A photo uploaded before the check existed may fail it: then no card image is made, and the student is told why.
  const [badPhoto, setBadPhoto] = useState<{ photo: string; problem: PhotoError } | null>(null);
  const onBadPhoto = useCallback((photo: string, problem: PhotoError) => setBadPhoto({ photo, problem }), []);
  /*
   * The photo is saved, but this phone cannot show it or make the card from it: each is remembered with the
   * photo's address, so a new photo starts clean. The student gets the reason and a "Try again" button.
   */
  const [brokenPhoto, setBrokenPhoto] = useState<string | null>(null);
  const [prepareError, setPrepareError] = useState<{ photo: string; error: unknown } | null>(null);
  // The same photo fetched through the API (for the card image): shown when its own link does not load.
  const [apiPhoto, setApiPhoto] = useState<{ photo: string; data: string } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const onPhotoData = useCallback((photo: string, data: string) => setApiPhoto({ photo, data }), []);
  const onPrepareError = useCallback(
    (photo: string, err: unknown) => {
      if (err instanceof ApiError && err.status === 401) return fail(err);
      setPrepareError({ photo, error: err });
      // The file is gone: no 24-hour wait, the student sends the photo again (the server allows it too).
      if (err instanceof ApiError && err.status === 404) setStudent((s) => ({ ...s, next_upload_at: null }));
    },
    [fail],
  );
  const onCardReady = useCallback((photo: string, png: Blob) => setCardImage({ photo, png }), []);

  // One photo per 24 hours: until then the upload button is replaced by a notice. Re-render when the
  // wait is over, so a student who keeps the page open can upload without signing in again.
  const waitUntil = useWaitUntil(student.next_upload_at);

  /**
   * One step: the student picks, takes or drops a photo and it is uploaded straight away (shrunk to
   * under 2 MB first when large). The photo shows on the card while it uploads. A wrong photo is
   * fixed by uploading another one.
   */
  async function choose(picked: File | undefined) {
    if (!picked || busy || !student.can_upload_photo || !student.uploads_open || waitUntil) return;
    setError(null);
    setDone(false);
    const notUploaded = t("Your photo was not uploaded", "រូបថតរបស់អ្នកមិនត្រូវបានបញ្ចូលទេ");
    if (picked.type && !picked.type.startsWith("image/")) return setError({ title: notUploaded, message: t("Please choose a photo (JPG or PNG).", "សូមជ្រើសរើសរូបថត (JPG ឬ PNG)។") });

    let ready: File;
    setShrinking(true);
    try {
      ready = await prepareCardPhoto(picked); // blurred, small or not one human face: never uploaded
    } catch (err) {
      setError({
        title: notUploaded,
        message: err instanceof PhotoError ? t(err.message, err.km) : t("This photo could not be opened. Please choose a JPG or PNG image.", "មិនអាចបើករូបថតនេះបានទេ។ សូមជ្រើសរើសរូបភាព JPG ឬ PNG។"),
      });
      return;
    } finally {
      setShrinking(false);
    }

    setFile(ready);
    setUploading(true);
    try {
      const saved = await publicPhotoApi.upload(credentials, ready);
      // The picked photo stays on the card until the saved one is here, so the box is not empty in between.
      if (saved.photo_url) await imageSettled(saved.photo_url);
      setStudent(saved);
      setDone(true);
    } catch (err) {
      // 403: the registrar closed uploads after this page was opened; show the closed notice.
      if (err instanceof ApiError && err.status === 403) setStudent((s) => ({ ...s, uploads_open: false }));
      fail(err);
      // Status 0 = no answer: the photo may have arrived, so only the message is shown, not "not uploaded".
      if (err instanceof ApiError && err.status > 0) setError((e) => e && { ...e, title: notUploaded });
    } finally {
      setFile(null);
      setUploading(false);
    }
  }

  const busy = shrinking || uploading;

  // Only a valid card, as saved (not while a new photo waits to be uploaded), can be downloaded, and
  // only once per photo: after that the server refuses the photo the image is built from.
  const hasCard = student.card_valid && !!student.photo_url;
  const problem = badPhoto && badPhoto.photo === student.photo_url ? badPhoto.problem : null;
  const canDownload = hasCard && !student.card_downloaded && !problem;
  const png = canDownload && cardImage?.photo === student.photo_url ? cardImage.png : null;
  const cardFailed = canDownload && !png && prepareError?.photo === student.photo_url ? prepareError.error : null;
  const preparing = canDownload && !png && !cardFailed;

  // What the card shows: the picked photo while it uploads, else the saved one, by its link or through the API.
  const linkBroken = !!student.photo_url && brokenPhoto === student.photo_url;
  const viaApi = linkBroken && apiPhoto?.photo === student.photo_url ? apiPhoto.data : null;
  const shownPhoto = preview ?? viaApi ?? student.photo_url;
  const photoHidden = linkBroken && shownPhoto === student.photo_url;

  /** Signs in again with the same session (does not count as a sign-in): fresh photo link, then everything is tried again. */
  async function retry() {
    if (retrying || busy) return;
    setRetrying(true);
    setError(null);
    try {
      const { student: fresh } = await publicPhotoApi.login(credentials);
      setStudent(fresh);
      setBrokenPhoto(null);
      setPrepareError(null);
      setAttempt((n) => n + 1);
    } catch (err) {
      fail(err);
    } finally {
      setRetrying(false);
    }
  }

  async function download() {
    if (!png || saving) return;
    setSaving(true);
    try {
      // Counted only once it was saved: closing the phone's share sheet keeps the student's turn.
      if (await saveImage(png, `id-card-${student.student_code}.png`)) {
        setStudent(await publicPhotoApi.markDownloaded(credentials));
      }
    } catch (err) {
      // 409: already downloaded (e.g. in another tab); show the downloaded state.
      if (err instanceof ApiError && err.status === 409) setStudent((s) => ({ ...s, card_downloaded: true }));
      fail(err);
    } finally {
      setSaving(false);
    }
  }

  // Download card · Log out, like a phone app's tab bar. Uploading has its own big button under the
  // card, so it is not repeated here.
  const actions = (
    <div className={cn("grid w-full gap-2.5", hasCard ? "grid-cols-[2fr_1fr]" : "grid-cols-1")}>
      {hasCard && student.card_downloaded && (
        <BarButton icon={CircleCheck} label={t("Card downloaded", "បានទាញយកកាតរួច")} onClick={() => undefined} disabled />
      )}
      {canDownload && (
        <BarButton
          primary
          icon={saving ? undefined : Download}
          loading={saving || preparing}
          label={preparing ? t("Preparing…", "កំពុងរៀបចំ…") : saving ? t("Saving…", "កំពុងរក្សាទុក…") : t("Download card", "ទាញយកកាត")}
          onClick={() => void download()}
          disabled={!png || busy || saving}
        />
      )}
      <BarButton icon={LogOut} label={t("Log out", "ចាកចេញ")} onClick={() => onSignOut()} disabled={uploading} />
    </div>
  );

  return (
    // One screen, no scrolling, on every device. The column is at least the height left between the
    // app bar and the bottom bar: 7.5rem + 3px = app bar 3.5rem with its 3px gold line + the page's
    // top and bottom padding; the extra bottom padding keeps clear of the fixed bottom bar. The card
    // takes whatever height is left and shrinks to fit; only on a very short phone, where it would
    // get too small, does the page grow and scroll. Gaps follow the screen height (clamp), so short
    // phones stay tight and tall screens breathe.
    // Phone and tablet: one column, like an app, centred on the screen. The card box grows into the
    // free height but never past the card's own height at full width (100cqw × 54/85.6), so a tall
    // phone gets balanced space around the whole column instead of empty bands around the card.
    // Laptop (lg; `public-wide` widens the page): the card on the left; name, upload, rules and
    // buttons on the right, centred by the two flexible outer grid rows; no bottom bar (9rem + 3px:
    // the page's top padding is larger there).
    // Phone held sideways (landscape-phone, globals.css): too short for one screen, so two columns —
    // the card stays in view on the left while the right column scrolls — and the buttons sit in
    // the column instead of a bottom bar that would cover a quarter of the screen.
    <div className="public-no-footer public-wide public-landscape-wide @container flex min-h-[calc(100dvh-7.5rem-3px)] w-full min-w-0 flex-col justify-center gap-[clamp(0.75rem,1.6dvh,1rem)] overflow-x-clip pb-[calc(2.5rem+env(safe-area-inset-bottom))] landscape-phone:grid landscape-phone:min-h-0 landscape-phone:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] landscape-phone:items-start landscape-phone:gap-x-6 landscape-phone:pb-2 landscape-phone:[&_.public-bottombar]:hidden lg:grid lg:min-h-[calc(100dvh-9rem-3px)] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)_auto_auto_minmax(0,1fr)] lg:gap-x-12 lg:gap-y-4 lg:pb-0">
      <KbachBackdrop />

      <StudentHeader student={student} photo={photoHidden ? null : shownPhoto} uploading={!!file} className="landscape-phone:col-start-2 landscape-phone:row-start-1 lg:col-start-2 lg:row-start-2" />

      {/* The official card, exactly as printed; the chosen photo shows on it while it uploads.
          Never smaller than a readable card: on a very short phone the page scrolls a little instead. */}
      <div className="exam-rise relative max-h-[calc(100cqw*54/85.6)] min-h-[6.25rem] flex-1 drop-shadow-[0_14px_28px_rgb(8_14_35/0.28)] tiny:min-h-20 md:aspect-[85.6/54] md:max-h-none md:flex-none landscape-phone:sticky landscape-phone:top-[4.75rem] landscape-phone:col-start-1 landscape-phone:row-span-2 landscape-phone:row-start-1 landscape-phone:aspect-[85.6/54] landscape-phone:max-h-none landscape-phone:min-h-0 lg:col-start-1 lg:row-span-full lg:aspect-auto lg:min-h-72">
        {/* Absolute, so the card measures the space the column leaves it rather than its own size. */}
        <CardPreview key={attempt} card={{ ...student, photo_url: shownPhoto }} onPhotoError={setBrokenPhoto} maxScale={2} fitHeight className="absolute inset-0 h-auto w-auto" invalidLabel={t("Not valid", "មិនមានសុពលភាព")} />
      </div>

      {/* Everything under the card on a phone; the right-hand column on a laptop. */}
      <div className="flex min-w-0 shrink-0 flex-col gap-[clamp(0.625rem,1.5dvh,1rem)] landscape-phone:col-start-2 landscape-phone:row-start-2 lg:col-start-2 lg:row-start-3">
        {/* Problems come first, right under the card, so they are seen without scrolling. Success shows in the
            upload button, and an invalid card in the header and the contact line. */}
        {error && (
          <Notice tone="danger" icon={TriangleExclamationPoint} role="alert" title={error.title}>
            {error.message}
          </Notice>
        )}

        {problem && !error && (
          <Notice tone="danger" icon={TriangleExclamationPoint} role="alert" title={t("This photo cannot be used on your card", "រូបថតនេះមិនអាចប្រើនៅលើកាតបានទេ")}>
            {t(problem.message, problem.km)}
          </Notice>
        )}

        {!error && !busy && (cardFailed || (photoHidden && !preparing && !problem)) && (
          <LoadProblem error={cardFailed} retrying={retrying} onRetry={() => void retry()} />
        )}

        {/* Special case: an admin let this student upload one photo outside the normal rules. */}
        {student.special_upload && !busy && (
          <p role="status" className="flex items-center gap-2 rounded-2xl border border-success/30 bg-success-soft/70 px-3.5 py-2 text-xs leading-[1.6] font-semibold text-success-soft-fg">
            <CircleCheck size={16} aria-hidden="true" className="shrink-0" />
            {t("You can upload a new photo now.", "អ្នកអាចដាក់បញ្ចូលរូបថតថ្មី")}
          </p>
        )}

        {!student.can_upload_photo ? (
          <UploadNotice tone="warning" icon={Lock} title={t("Photo upload is not available", "មិនអាចបញ្ចូលរូបថតបានទេ")}>
            {t(
              "Only students who are studying this semester can upload a photo. Please contact the Registrar's Office.",
              "មានតែនិស្សិតដែលកំពុងសិក្សាក្នុងឆមាសនេះប៉ុណ្ណោះ ដែលអាចបញ្ចូលរូបថតបាន។ សូមទាក់ទងការិយាល័យសិក្សា។",
            )}
          </UploadNotice>
        ) : !student.uploads_open && done ? (
          // Just uploaded with a special pass while uploads are closed: confirm it rather than say "closed".
          <UploadNotice tone="success" icon={CircleCheck} title={t("Photo uploaded", "បានបញ្ចូលរូបថតរួចរាល់")}>
            {t("Your new photo is on your card.", "រូបថតថ្មីរបស់អ្នកមាននៅលើកាតហើយ។")}
          </UploadNotice>
        ) : !student.uploads_open ? (
          <UploadsClosed opensAt={student.uploads_opens_at} />
        ) : waitUntil ? (
          <UploadWait until={waitUntil} justUploaded={done} />
        ) : (
          <UploadZone
            hasPhoto={!!student.photo_url}
            shrinking={shrinking}
            uploading={uploading}
            done={done}
            onFile={(picked) => void choose(picked)}
          />
        )}

        {hasCard && student.card_downloaded && (
          <p role="status" className="rounded-2xl border border-success/30 bg-success-soft/60 px-3.5 py-2 text-xs leading-[1.6] text-success-soft-fg">
            {t("You downloaded your card. Upload a new photo to download it again.", "អ្នកបានទាញយកកាតរបស់អ្នករួចហើយ។ សូមបញ្ចូលរូបថតថ្មី ដើម្បីទាញយកម្តងទៀត។")}
          </p>
        )}

        <PhotoRules />

        {/* Tiny phones: just the Telegram button, unless the card is invalid (then the words matter). */}
        {/* Sits straight on the backdrop, so its words get a frosted backing to stay readable. */}
        <OfficeContact
          compact
          cardInvalid={!student.card_valid}
          className={cn("[&>p]:rounded-full [&>p]:bg-surface/75 [&>p]:px-3 [&>p]:py-1 [&>p]:backdrop-blur-md", student.card_valid && "tiny:[&>p]:hidden")}
        />

        {/* Laptop: the bottom bar's buttons sit here instead. */}
        <div className="hidden landscape-phone:block lg:block">{actions}</div>
      </div>

      {preparing && <CardImagePreparer key={student.photo_url} student={student} credentials={credentials} onPhoto={onPhotoData} onReady={onCardReady} onBadPhoto={onBadPhoto} onError={onPrepareError} />}

      <PublicBottomBar phoneOnly>{actions}</PublicBottomBar>
    </div>
  );
}

/** Waits until a picture is in the browser's cache, has failed, or 8 s have passed (a slow phone moves on). */
function imageSettled(url: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = img.onerror = () => resolve();
    img.src = url;
    setTimeout(resolve, 8_000);
  });
}

/** The photo is saved, but it cannot be shown (no `error`) or the card cannot be made from it: why, and "Try again". */
function LoadProblem({ error, retrying, onRetry }: { error: unknown; retrying: boolean; onRetry: () => void }) {
  const { t } = usePublicLang();
  const missing = error instanceof ApiError && error.status === 404;
  const title = missing
    ? t("Your photo is missing", "រកមិនឃើញរូបថតរបស់អ្នក")
    : error
      ? t("Your photo is saved, but your card is not ready", "រូបថតរបស់អ្នកបានរក្សាទុកហើយ ប៉ុន្តែកាតមិនទាន់រួចរាល់ទេ")
      : t("Your photo is saved, but it did not load", "រូបថតរបស់អ្នកបានរក្សាទុកហើយ ប៉ុន្តែមិនអាចបង្ហាញបានទេ");
  const message = !error
    ? t("Check your internet connection and try again.", "សូមពិនិត្យអ៊ីនធឺណិត ហើយព្យាយាមម្តងទៀត។")
    : error instanceof PhotoError
      ? t(error.message, error.km)
      : firstErrorMessage(error, t);

  return (
    <Notice tone="danger" icon={TriangleExclamationPoint} role="alert" title={title}>
      {message}
      {/* A missing file does not come back: the upload button under this message is the way on. */}
      {!missing && (
        <Button variant="outline" size="sm" leftIcon={RotateCcw} loading={retrying} onClick={onRetry} className="mt-2 flex">
          {t("Try again", "ព្យាយាមម្តងទៀត")}
        </Button>
      )}
    </Notice>
  );
}

/**
 * Top of the signed-in screen: the student's name in the midnight-and-gold look of the public pages,
 * with a gold foil line like the printed card, the photo (or initials), the card number and status.
 */
function StudentHeader({ student, photo, uploading, className }: { student: PublicStudent; photo: string | null; uploading: boolean; className?: string }) {
  const { t } = usePublicLang();
  const initials = student.name_en
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("");

  return (
    <section
      aria-labelledby="student-name"
      className={cn("exam-rise relative shrink-0 overflow-hidden rounded-[22px] bg-(image:--exam-grad) text-white shadow-(--exam-glow) ring-1 ring-(--wu-gold-bright)/25 ring-inset", className)}
    >
      <span aria-hidden="true" className="public-gold-line absolute inset-x-0 top-0" />
      {/* Soft gold light in the corner, for depth. */}
      <span aria-hidden="true" className="pointer-events-none absolute -top-20 -right-16 size-44 rounded-full bg-(--wu-gold-bright)/15 blur-3xl" />

      <div className="relative flex items-center gap-3 p-[clamp(0.75rem,1.6dvh,1rem)] tiny:p-2.5">
        <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-2xl tiny:size-10 tiny:rounded-xl bg-white/8 text-lg font-bold tracking-wide ring-1 ring-(--wu-gold-bright)/55 ring-offset-2 ring-offset-[#14203f]">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- student photo or local preview
            <img src={photo} alt="" className="size-full object-cover" />
          ) : (
            <span className="public-gold">{initials}</span>
          )}
        </span>

        <div className="min-w-0 flex-1">
          <p className="public-gold text-[11px] leading-[1.6] font-semibold tracking-[0.08em] tiny:hidden">{t("Hello,", "សួស្តី,")}</p>
          {/* Khmer name as the headline (bigger), then the English name and the card number together
              on the line under it. Without a Khmer name the English name is the headline.
              text-white: headings otherwise take the page's text colour (globals.css). */}
          <h1 id="student-name" className="truncate text-[clamp(1.05rem,4.6vw,1.3rem)] leading-[1.5] font-bold text-white">
            {student.name_kh || student.name_en}
          </h1>
          <div className="flex min-w-0 items-center gap-2">
            {student.name_kh && <p className="min-w-0 truncate text-[13px] leading-[1.6] font-semibold tracking-wide text-white/75">{student.name_en}</p>}
            <span className="inline-flex shrink-0 items-center rounded-md bg-(--wu-gold-bright)/12 px-1.5 py-px text-[11px] leading-[1.6] font-semibold tracking-[0.08em] text-(--wu-gold-bright) tabular-nums ring-1 ring-(--wu-gold-bright)/35 ring-inset">
              <span className="sr-only">{t("Student ID", "អត្តលេខនិស្សិត")} </span>
              {formatCardId(student.student_code)}
            </span>
          </div>
        </div>

        <ValidityMark valid={student.card_valid} uploading={uploading} />
      </div>
    </section>
  );
}

/**
 * The card's status as a round badge at the right of the name card: a green tick for a valid card,
 * a red cross for an invalid one, a spinner while a photo uploads. Glossy gradient with a soft halo
 * of the same colour; the words are read out by screen readers and shown on hover.
 */
function ValidityMark({ valid, uploading }: { valid: boolean; uploading: boolean }) {
  const { t } = usePublicLang();
  const label = uploading ? t("Uploading…", "កំពុងបញ្ចូល…") : valid ? t("Card valid", "កាតមានសុពលភាព") : t("Card not valid", "កាតមិនមានសុពលភាព");
  // The app's own status colours (the theme has no default Tailwind palette).
  const look = uploading ? "bg-warning ring-warning/25 shadow-warning/40" : valid ? "bg-success ring-success/25 shadow-success/45" : "bg-danger ring-danger/25 shadow-danger/45";

  return (
    <span role="status" aria-label={label} title={label} className="relative shrink-0 self-center">
      <span aria-hidden="true" className={cn("relative grid size-10 place-items-center rounded-full text-white shadow-lg ring-4", look)}>
        {/* Light from the top, so the badge reads as a raised seal. */}
        <span className="absolute inset-0 rounded-full bg-linear-to-b from-white/35 to-transparent to-55%" />
        <span className="absolute inset-[3px] rounded-full ring-1 ring-white/40 ring-inset" />
        {uploading ? <LoadingSpinner size={18} label={null} /> : valid ? <Check size={22} strokeWidth={3.25} className="relative drop-shadow-sm" /> : <X size={20} strokeWidth={3.25} className="relative drop-shadow-sm" />}
      </span>
    </span>
  );
}

/**
 * The big upload button under the card: one tap to take or choose a photo (or, on a computer, drop
 * one on it), uploaded at once. It also shows progress and "uploaded", so no extra message is needed.
 *
 * The file field itself lies invisibly over the whole box, so the student taps the real field. Do not go back
 * to a button that opens a hidden field with click(): browsers inside apps (Messenger...) may ignore that.
 */
function UploadZone({
  hasPhoto,
  shrinking,
  uploading,
  done,
  onFile,
}: {
  hasPhoto: boolean;
  shrinking: boolean;
  uploading: boolean;
  done: boolean;
  onFile: (file: File | undefined) => void;
}) {
  const { t } = usePublicLang();
  const [dragging, setDragging] = useState(false);
  const busy = shrinking || uploading;
  const slow = useSlow(busy);
  // The face check is a download of its own: started now, it is usually ready when the photo is chosen.
  useEffect(preloadPhotoCheck, []);

  const title = shrinking
    ? t("Preparing your photo…", "កំពុងរៀបចំរូបថត…")
    : uploading
      ? t("Uploading your photo…", "កំពុងបញ្ចូលរូបថត…")
      : dragging
        ? t("Drop the photo here", "ទម្លាក់រូបថតនៅទីនេះ")
        : hasPhoto
          ? t("Upload new photo", "បញ្ចូលរូបថតថ្មី")
          : t("Upload your photo", "បញ្ចូលរូបថតរបស់អ្នក");
  const hint = slow
    ? t("Slow internet. Please keep this page open.", "អ៊ីនធឺណិតយឺត។ សូមកុំបិទទំព័រនេះ។")
    : busy
    ? t("Please wait a moment", "សូមរង់ចាំបន្តិច")
    : done
      ? t("Photo uploaded · tap to change it", "បានបញ្ចូលរូបថត · ចុចដើម្បីប្តូរ")
      : t("Tap to take or choose a photo", "ចុចដើម្បីថត ឬជ្រើសរើសរូបថត");

  return (
    <>
      <div
        aria-busy={busy}
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!busy) onFile(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          "group relative flex w-full shrink-0 items-center gap-3.5 overflow-hidden rounded-[22px] border px-3.5 py-[clamp(0.5rem,1.2dvh,0.75rem)] text-left",
          "transition-[transform,box-shadow,background-color,border-color] duration-200 ease-out",
          "has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-primary/25",
          !busy && "hover:-translate-y-px hover:border-primary/60 hover:bg-primary-soft/70 hover:shadow-md active:translate-y-0 active:scale-[0.99]",
          dragging ? "border-dashed border-primary bg-primary-soft shadow-md" : done ? "border-success/40 bg-success-soft/50" : "border-border bg-surface shadow-xs",
        )}
      >
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl transition-colors tiny:size-9 tiny:rounded-xl", done && !busy ? "bg-success text-white shadow-sm" : "public-icon")}>
          {busy ? <LoadingSpinner size={20} label={null} /> : done ? <CircleCheck size={22} aria-hidden="true" /> : <Camera size={22} aria-hidden="true" className="transition-transform duration-200 group-hover:scale-110" />}
        </span>

        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] leading-[1.6] font-bold">{title}</span>
          <span className={cn("block truncate text-xs leading-[1.6]", done && !busy ? "font-medium text-success-soft-fg" : "text-fg-muted")}>{hint}</span>
        </span>

        {!busy && (
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-surface text-fg-muted transition-transform duration-200 group-hover:translate-x-0.5">
            <ChevronRight size={16} />
          </span>
        )}

        {/* Thin moving line along the bottom while the photo is prepared and uploaded. */}
        {busy && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 animate-pulse bg-primary" />}

        <input
          id="photo"
          type="file"
          accept="image/*"
          aria-label={`${title}. ${hint}`}
          disabled={busy}
          className={cn("absolute inset-0 z-10 size-full opacity-0 file:cursor-pointer", busy ? "cursor-wait" : "cursor-pointer")}
          onChange={(e) => {
            onFile(e.target.files?.[0]);
            e.target.value = ""; // choosing the same file again still triggers onChange
          }}
        />
      </div>
      {!busy && isInAppBrowser() && (
        <p className="px-1 text-center text-xs leading-[1.6] text-fg-muted">
          {t("Photos do not open? Open this page in Chrome or Safari.", "មិនអាចជ្រើសរើសរូបថតបាន? សូមបើកទំព័រនេះក្នុង Chrome ឬ Safari។")}
        </p>
      )}
    </>
  );
}

/** Opened inside another app (a link tapped in Messenger, Telegram...): some of these browsers cannot open the photo gallery. */
function isInAppBrowser(): boolean {
  return /FBAN|FBAV|FB_IAB|Instagram|Telegram|TikTok|musical_ly|Line\/|; wv\)/i.test(navigator.userAgent);
}

/** True once `busy` has lasted 6 seconds, so a long wait gets an explanation. */
function useSlow(busy: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), 6_000);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [busy]);
  return slow;
}

/** The wait end as a Date while it is still ahead, else null; updates itself when the time comes. */
function useWaitUntil(iso: string | null): Date | null {
  const [, setTick] = useState(0);
  const until = iso ? new Date(iso) : null;
  const waiting = !!until && until.getTime() > new Date().getTime();
  useEffect(() => {
    if (!iso) return;
    const ms = new Date(iso).getTime() - new Date().getTime();
    if (ms <= 0) return;
    // setTimeout holds at most ~24.8 days; the wait is a day, but cap it anyway.
    const timer = setTimeout(() => setTick((n) => n + 1), Math.min(ms + 500, 2_000_000_000));
    return () => clearTimeout(timer);
  }, [iso]);
  return waiting ? until : null;
}

/**
 * "23 Dec 2026, 11:25" (24-hour clock), the same in both languages: browsers' Khmer date formats
 * differ (some fall back to "Dec 23, 2026, 11:25 AM"), and the card itself prints dates this way.
 */
const whenFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const when = (date: Date) => whenFormat.format(date);

/** A notice in the upload button's place: same size and shape, so the screen does not jump. */
function UploadNotice({ tone, icon: NoticeIcon, title, children }: { tone: "warning" | "success" | "info"; icon: IconComponent; title: string; children: ReactNode }) {
  const styles = {
    warning: { box: "border-warning/40 bg-warning-soft/70", icon: "bg-warning", title: "text-warning-soft-fg" },
    success: { box: "border-success/40 bg-success-soft/60", icon: "bg-success", title: "text-success-soft-fg" },
    info: { box: "border-border bg-surface shadow-xs", icon: "bg-primary", title: "text-fg" },
  }[tone];
  return (
    <div role="status" className={cn("flex w-full shrink-0 items-center gap-3.5 rounded-[22px] border px-3.5 py-[clamp(0.5rem,1.2dvh,0.75rem)]", styles.box)}>
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl text-white shadow-sm tiny:size-9 tiny:rounded-xl", styles.icon)}>
        <NoticeIcon size={20} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block text-[15px] leading-[1.6] font-bold", styles.title)}>{title}</span>
        <span className="block text-xs leading-[1.6] text-fg-muted">{children}</span>
      </span>
    </div>
  );
}

/**
 * Shown instead of the upload button while the registrar has closed photo uploads (for example while
 * cards are being printed), or before the collection period starts. The student can still check and
 * download their card.
 */
function UploadsClosed({ opensAt }: { opensAt: string | null }) {
  const { t } = usePublicLang();
  const opens = opensAt ? new Date(opensAt) : null;

  if (opens && opens > new Date()) {
    return (
      <UploadNotice tone="info" icon={Clock} title={t(`Photo uploads open on ${when(opens)}`, `ការបញ្ចូលរូបថតនឹងបើកនៅ ${when(opens)}`)}>
        {t("Please come back then to upload your photo. You can already view your card.", "សូមត្រឡប់មកវិញនៅពេលនោះ ដើម្បីបញ្ចូលរូបថត។ អ្នកអាចមើលកាតរបស់អ្នកបានឥឡូវនេះ។")}
      </UploadNotice>
    );
  }
  return (
    <UploadNotice tone="warning" icon={Lock} title={t("Photo uploads are closed", "ការបញ្ចូលរូបថតត្រូវបានបិទ")}>
      {t("You can still view and download your card. Contact the Registrar's Office to change your photo.", "អ្នកនៅតែអាចមើល និងទាញយកកាតរបស់អ្នកបាន។ សូមទំនាក់ទំនងការិយាល័យសិក្សា ដើម្បីប្តូររូបថត។")}
    </UploadNotice>
  );
}

/** After an upload: the next photo may be sent 24 hours later (the server refuses it before then). */
function UploadWait({ until, justUploaded }: { until: Date; justUploaded: boolean }) {
  const { t } = usePublicLang();
  return (
    <UploadNotice
      tone={justUploaded ? "success" : "info"}
      icon={justUploaded ? CircleCheck : Clock}
      title={justUploaded ? t("Photo uploaded", "បានបញ្ចូលរូបថតរួចរាល់") : t("Your photo is uploaded", "រូបថតរបស់អ្នកត្រូវបានបញ្ចូលរួចហើយ")}
    >
      {t(`You can change it again after ${when(until)}.`, `អ្នកអាចប្តូររូបថតម្តងទៀតបន្ទាប់ពី ${when(until)}។`)}
    </UploadNotice>
  );
}

/**
 * The Registrar's Office's photo rules: it refuses photos that break them. Two columns of short
 * lines; minmax(0,1fr) lets long Khmer words (no spaces to break at) wrap instead of widening the page.
 */
function PhotoRules() {
  const { t } = usePublicLang();
  return (
    <section className="public-card exam-rise min-w-0 shrink-0 px-3.5 py-[clamp(0.5rem,1.2dvh,0.75rem)]" aria-labelledby="photo-rules-heading">
      {/* Hidden on short screens (still read by screen readers) to keep the page on one screen. */}
      <div className="mb-2 flex items-center justify-between gap-2 border-b border-border pb-1.5 [@media(max-height:720px)]:sr-only">
        <h2 id="photo-rules-heading" className="flex items-center gap-1.5 text-sm leading-[1.6] font-bold">
          <ListChecks size={15} className="text-primary" aria-hidden="true" />
          {t("Photo guidelines", "លក្ខខណ្ឌរូបថត")}
        </h2>
        <span className="truncate text-[11px] font-medium text-fg-muted">{t("Other photos are refused", "រូបថតផ្សេងពីនេះនឹងត្រូវបដិសេធ")}</span>
      </div>
      {/* Green ✓ = what the photo must be; red ✕ = what is refused. */}
      <ul className="flex flex-wrap gap-1.5 tiny:gap-1">
        <Tip kind="do">{t("Sharp, clear, high quality", "រូបថតច្បាស់ មិនព្រិល គុណភាពខ្ពស់")}</Tip>
        <Tip kind="do">{t("Coat, white background", "ពាក់អាវធំ ផ្ទៃខាងក្រោយពណ៌ស")}</Tip>
        <Tip kind="dont">{t("No glasses, no dyed hair", "មិនពាក់វ៉ែនតា មិនលាបពណ៌សក់")}</Tip>
        <Tip kind="dont">{t("No Photoshop or AI", "មិនកែរូបដោយ Photoshop ឬ AI")}</Tip>
        <Tip kind="dont">{t("Not re-photographed from a phone screen", "មិនមែនជារូបថតដែលថតចម្លងពីអេក្រង់ទូរស័ព្ទ")}</Tip>
      </ul>
    </section>
  );
}

/** Logo of the ID card system: the university crest on a white tile. */
function SystemLogo({ className }: { className?: string }) {
  return (
    // Smaller on short screens (`short:`, globals.css) so the sign-in form fits without scrolling.
    <span className={cn("grid size-24 place-items-center rounded-[28px] bg-white shadow-lg ring-1 ring-border short:size-16 short:rounded-[20px]", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
      <img src="/logo_wu.webp" alt="Western University" className="h-16 w-auto short:h-11" />
    </span>
  );
}

/**
 * Footer of the portal: who to contact for help.
 * `compact`: one line, for the one-screen signed-in view; `cardInvalid` turns its text into the
 * "card not valid, contact the office" message (a dropped-out, deferred... student, decided by the server).
 */
function OfficeContact({ compact = false, cardInvalid = false, className }: { compact?: boolean; cardInvalid?: boolean; className?: string }) {
  const { t } = usePublicLang();
  return (
    <footer className={cn("flex items-center justify-center gap-x-2.5 gap-y-1.5 text-center text-sm text-fg-muted", compact ? "shrink-0 flex-wrap" : "mt-6 flex-col", className)}>
      <p className={cn("leading-[1.6]", compact && "text-xs", cardInvalid && "font-semibold text-danger")} role={cardInvalid ? "status" : undefined}>
        {cardInvalid
          ? t("Card not valid? Contact the Registrar's Office", "កាតមិនមានសុពលភាព? សូមទំនាក់ទំនងការិយាល័យសិក្សា")
          : compact
            ? t("Contact the Registrar's Office", "ទំនាក់ទំនងការិយាល័យសិក្សា")
            : t("For more information, contact the Registrar's Office", "សម្រាប់ព័ត៌មានបន្ថែម សូមទំនាក់ទំនងការិយាល័យសិក្សា")}
      </p>
      <OfficeTelegramLink compact={compact} />
    </footer>
  );
}

/**
 * Icon-over-label button of the bottom bar; `primary` is the filled main action. `loading` swaps the
 * icon for a spinner (the card image is still being prepared, or being saved).
 */
function BarButton({
  icon: BarIcon,
  label,
  onClick,
  disabled,
  loading = false,
  primary = false,
}: {
  icon?: IconComponent;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={loading || undefined}
      className={cn(
        "flex h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 text-xs leading-[1.5] font-semibold",
        "transition-[transform,background-color,box-shadow,opacity] duration-150 ease-out enabled:active:scale-[0.97]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:opacity-55",
        primary ? "exam-active border-0 text-white enabled:hover:brightness-110" : "border border-border bg-surface text-fg shadow-xs enabled:hover:bg-surface-hover",
      )}
    >
      {loading ? <LoadingSpinner size={18} label={null} /> : BarIcon && <BarIcon size={20} aria-hidden="true" />}
      <span className="max-w-full truncate">{label}</span>
    </button>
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
  onPhoto,
  onReady,
  onBadPhoto,
  onError,
}: {
  student: PublicStudent;
  credentials: PortalCredentials;
  /** The photo itself, as soon as it is here. */
  onPhoto: (photo: string, data: string) => void;
  onReady: (photo: string, png: Blob) => void;
  onBadPhoto: (photo: string, problem: PhotoError) => void;
  onError: (photo: string, error: unknown) => void;
}) {
  const url = student.photo_url ?? "";
  const [card, setCard] = useState<PublicStudent | null>(null);

  useEffect(() => {
    let cancelled = false;
    publicPhotoApi
      .photoDataUrl(credentials)
      .then(async (photo) => {
        if (!cancelled) onPhoto(url, photo);
        await checkPhoto(photo);
        if (!cancelled) setCard({ ...student, photo_url: photo });
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof PhotoError && err.aboutPhoto) onBadPhoto(url, err);
        else onError(url, err);
      });
    return () => {
      cancelled = true;
    };
  }, [student, url, credentials, onPhoto, onBadPhoto, onError]);

  const ready = useCallback((png: Blob) => onReady(url, png), [onReady, url]);
  const failed = useCallback((err: unknown) => onError(url, err), [onError, url]);

  return card ? <CardImageRenderer card={card} onReady={ready} onError={failed} /> : null;
}

/* ───────────────────────────── Small pieces ───────────────────────────── */

function PortalSkeleton() {
  const { t } = usePublicLang();
  return (
    <div className="public-no-footer space-y-4" aria-busy="true" aria-label={t("Loading your card…", "កំពុងផ្ទុកកាតរបស់អ្នក…")}>
      <Skeleton className="h-8 w-40 rounded-xl" />
      <Skeleton className="aspect-[85.6/54] w-full rounded-3xl" />
    </div>
  );
}

function Notice({ tone, icon: NoticeIcon, role, title, className, children }: { tone: "danger" | "success"; icon?: IconComponent; role: "alert" | "status"; title?: string; className?: string; children: ReactNode }) {
  return (
    <div
      role={role}
      className={cn("flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm", tone === "danger" ? "bg-danger-soft text-danger-soft-fg" : "bg-success-soft font-medium text-success-soft-fg", className)}
    >
      {NoticeIcon && <NoticeIcon size={18} className="mt-0.5 shrink-0" aria-hidden="true" />}
      <div className="min-w-0">
        {title && <p className="font-bold">{title}</p>}
        {children}
      </div>
    </div>
  );
}

/** One photo rule as a pill: green with ✓ for what the photo must be, red with ✕ for what is refused. */
function Tip({ kind, children }: { kind: "do" | "dont"; children: ReactNode }) {
  const ok = kind === "do";
  const Mark = ok ? Check : X;
  return (
    <li
      className={cn(
        "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border py-1 pr-3 pl-1 text-xs leading-[1.5] font-semibold shadow-xs",
        ok ? "border-success/30 bg-success-soft/70 text-success-soft-fg" : "border-danger/25 bg-danger-soft/70 text-danger-soft-fg",
      )}
    >
      <span className={cn("grid size-5 shrink-0 place-items-center rounded-full text-white shadow-sm", ok ? "bg-success" : "bg-danger")}>
        <Mark size={12} strokeWidth={3} aria-hidden="true" />
      </span>
      <span className="sr-only">{ok ? "Required:" : "Not allowed:"}</span>
      <span className="min-w-0 break-words">{children}</span>
    </li>
  );
}
