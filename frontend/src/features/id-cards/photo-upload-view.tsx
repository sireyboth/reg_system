"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Camera,
  Check,
  CircleCheck,
  Clock,
  Download,
  Lock,
  RotateCcw,
  Send,
  TriangleExclamationPoint,
  X,
  type IconComponent,
} from "@/components/icons";
import { firstErrorMessage, studentPass, useOfficeTelegram, usePublicLang } from "@/components/public";
import { STUDENT_BUTTON, STUDENT_BUTTON_OUTLINE, STUDENT_CARD, StudentBody, StudentHeader, StudentNote } from "@/components/student";
import { Button, LoadingSpinner, Skeleton } from "@/components/ui";
import { ApiError } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { checkPhoto, preloadPhotoCheck, prepareCardPhoto } from "./check-photo";
import { portalSession, publicPhotoApi, type PortalCredentials, type PublicStudent } from "./api";
import { CardImageRenderer, saveImage } from "./card-image";
import { CardPreview } from "./card-preview";
import { formatCardId } from "./id-card";
import { PortalSignIn } from "./portal-sign-in";
import { PhotoError } from "./shrink-photo";

type Session = { student: PublicStudent; credentials: PortalCredentials };

/**
 * /id-photo, the student ID card page (no accounts): the student signs in with their student ID and the
 * shared password, checks their card, uploads a photo and saves the card as an image on their phone.
 * One of the student pages (src/app/(student)/): same look and bottom bar as the calendar and report, with its own sign-in.
 */
export function PhotoUploadView() {
  useNoZoom();
  const { t } = usePublicLang();
  const [session, setSession] = useState<Session | null>(null);
  const [resuming, setResuming] = useState(true);
  // Why the student is back on the sign-in screen (session ended, sign-in limit reached...).
  // The error itself when there is one, so its words follow a change of language.
  const [notice, setNotice] = useState<unknown>(null);
  const [left, setLeft] = useState(false);
  /** The student ID whose card is open. */
  const open = useRef<string | null>(null);
  const asking = useRef(false);

  const enter = useCallback((signed: Session) => {
    open.current = signed.credentials.student_code;
    portalSession.save(signed.credentials); // with the session key: a refresh does not count again
    studentPass.save(signed.student.campus?.code ?? null); // opens /home too, and picks the campus's Telegram
    setSession(signed);
  }, []);

  // Signed in already (on /login, or before a refresh): open the card straight away. The saved session
  // key continues that sign-in, so this does not use up one of the student's sign-ins (the first time after /home it does).
  // Next.js runs this again each time the student comes back with the bottom bar: nothing to do then.
  useEffect(() => {
    // One request at a time: after /home the saved sign-in has no session key yet, so each request would count.
    if (asking.current) return;
    const saved = portalSession.load();
    if (open.current) {
      if (open.current === saved?.student_code) return;
      // Signed out, or another student signed in, on /home: this page was only hidden, so the old card must go.
      open.current = null;
      setSession(null);
      setNotice(null);
      setLeft(false);
      setResuming(true);
    }
    asking.current = true;
    (saved ? publicPhotoApi.login(saved) : Promise.resolve(null))
      .then((signed) => {
        if (signed) enter(signed);
      })
      .catch((err) => {
        // Refused: that sign-in is over. No answer or a busy server: it is kept, so a refresh later still
        // opens the card without using up a sign-in.
        if (err instanceof ApiError && [401, 403, 422].includes(err.status)) portalSession.clear();
        setNotice(err);
      })
      .finally(() => {
        asking.current = false;
        setResuming(false);
      });
  }, [enter]);

  // Stable, so the card image (which depends on the error handler) is not prepared again on every render.
  const signOut = useCallback((reason?: string) => {
    open.current = null;
    portalSession.clear();
    if (!reason) studentPass.clear(); // the student chose to leave: /home asks to sign in again too
    setSession(null);
    setNotice(reason ?? null);
    setLeft(!reason); // no reason: the student chose to leave
    window.scrollTo({ top: 0 });
  }, []);

  if (resuming) return <PortalSkeleton />;
  if (left) return <SignedOut onSignIn={() => setLeft(false)} />;
  if (!session) {
    return (
      <PortalSignIn
        notice={notice ? (typeof notice === "string" ? notice : firstErrorMessage(notice, t)) : null}
        onSignIn={async (student_code, password) => {
          enter(await publicPhotoApi.login({ student_code, password }));
          window.scrollTo({ top: 0 }); // the keyboard may have pushed the page up
        }}
      />
    );
  }
  return <CardPortal initial={session.student} credentials={session.credentials} onSignOut={signOut} />;
}

/**
 * Keeps the page at its normal size, like an app. iPhones ignore the viewport's "no zoom" setting,
 * and a page zoomed in by a pinch can then be dragged left and right. So two-finger pinches are
 * cancelled here (Safari's gesture events, and multi-touch moves for other browsers). Single-finger
 * scrolling up and down is untouched; double-tap zoom is turned off with touch-pan-y on the page.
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

/* ───────────────────────────── Signed in ───────────────────────────── */

/**
 * The signed-in screen. Phone and tablet: the card with its download button, then the photo, the photo rules and
 * the office. Computer (lg+): the card on the left, the rest on the right.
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

  return (
    <>
      <StudentHeader title={t("ID card photo", "រូបថតកាតនិស្សិត")} />
      <StudentBody nav>
        <div className="touch-pan-y space-y-4 lg:grid lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start lg:gap-8 lg:space-y-0">
          <CardPanel student={student} uploading={!!file}>
            {/* The official card, exactly as printed; the chosen photo shows on it while it uploads. */}
            <CardPreview
              key={attempt}
              card={{ ...student, photo_url: shownPhoto }}
              onPhotoError={setBrokenPhoto}
              maxScale={2}
              className="drop-shadow-[0_12px_20px_rgb(28_29_25/0.22)]"
              invalidLabel={t("Not valid", "មិនមានសុពលភាព")}
            />
            {canDownload && (
              <Button
                type="button"
                // Not the theme's button colours: this panel is pastel in dark mode too, so the button stays black.
                className={cn(STUDENT_BUTTON, "mt-3.5 bg-(--app-on) text-white hover:bg-(--app-on-muted)")}
                leftIcon={cardFailed ? undefined : Download}
                loading={saving || preparing}
                loadingText={saving ? t("Saving…", "កំពុងរក្សាទុក…") : t("Preparing your card…", "កំពុងរៀបចំកាត…")}
                disabled={!png || busy || saving}
                onClick={() => void download()}
              >
                {t("Download card", "ទាញយកកាត")}
              </Button>
            )}
            {hasCard && student.card_downloaded && (
              <p role="status" className="mt-3.5 flex items-start gap-2.5 rounded-[18px] bg-white/60 px-3.5 py-2.5 text-sm leading-[1.7]">
                <CircleCheck size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
                {t("You downloaded your card. Upload a new photo to download it again.", "អ្នកបានទាញយកកាតរបស់អ្នករួចហើយ។ សូមបញ្ចូលរូបថតថ្មី ដើម្បីទាញយកម្តងទៀត។")}
              </p>
            )}
          </CardPanel>

          <div className="min-w-0 space-y-4">
            {/* Problems come first, right under the card. Success shows in the upload button. */}
            {error && <Notice title={error.title}>{error.message}</Notice>}

            {problem && !error && (
              <Notice title={t("This photo cannot be used on your card", "រូបថតនេះមិនអាចប្រើនៅលើកាតបានទេ")}>{t(problem.message, problem.km)}</Notice>
            )}

            {!error && !busy && (cardFailed || (photoHidden && !preparing && !problem)) && (
              <LoadProblem error={cardFailed} retrying={retrying} onRetry={() => void retry()} />
            )}

            {/* An invalid card: the office is the only way on, so it comes before the photo. */}
            {!student.card_valid && <OfficeLink cardInvalid />}

            {/* Special case: an admin let this student upload one photo outside the normal rules. */}
            {student.special_upload && !busy && (
              <p role="status" className="flex items-center gap-2.5 px-1 text-[15px] leading-[1.7] font-semibold">
                <CircleCheck size={20} aria-hidden="true" className="shrink-0 text-(--st-link)" />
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
              <UploadZone hasPhoto={!!student.photo_url} shrinking={shrinking} uploading={uploading} done={done} onFile={(picked) => void choose(picked)} />
            )}

            <PhotoRules />
            {student.card_valid && <OfficeLink />}

            <Button type="button" variant="outline" className={cn(STUDENT_BUTTON_OUTLINE, "text-base")} onClick={() => onSignOut()} disabled={uploading}>
              {t("Sign out", "ចាកចេញ")}
            </Button>
          </div>
        </div>

        {preparing && <CardImagePreparer key={student.photo_url} student={student} credentials={credentials} onPhoto={onPhotoData} onReady={onCardReady} onBadPhoto={onBadPhoto} onError={onPrepareError} />}
      </StudentBody>
    </>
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
    <Notice title={title}>
      {message}
      {/* A missing file does not come back: the upload button under this message is the way on. */}
      {!missing && (
        <Button variant="outline" size="sm" leftIcon={RotateCcw} loading={retrying} onClick={onRetry} className="mt-2 flex h-11 rounded-full border-current bg-transparent px-4 text-[15px] text-current hover:bg-white/20">
          {t("Try again", "ព្យាយាមម្តងទៀត")}
        </Button>
      )}
    </Notice>
  );
}

/** The green panel around the card: is the card valid, its number, a greeting, then the card. Pink when the card is not valid. */
function CardPanel({ student, uploading, children }: { student: PublicStudent; uploading: boolean; children: ReactNode }) {
  const { t } = usePublicLang();
  const valid = student.card_valid;
  const chip = "inline-flex min-h-8 items-center gap-2 rounded-full bg-white/60 px-3 text-sm leading-[1.7] font-semibold";
  return (
    <section aria-labelledby="student-name" className={cn("exam-rise min-w-0 rounded-[28px] p-3.5 text-(--app-on) lg:p-6", valid ? "app-hero" : "bg-(--app-pink)")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span role="status" className={chip}>
          {uploading ? <LoadingSpinner size={14} label={null} /> : <span aria-hidden="true" className={cn("size-2.5 rounded-full", valid ? "bg-(--app-go)" : "bg-(--app-alert)")} />}
          {uploading ? t("Uploading…", "កំពុងបញ្ចូល…") : valid ? t("Card valid", "កាតមានសុពលភាព") : t("Card not valid", "កាតមិនមានសុពលភាព")}
        </span>
        <span className={cn(chip, "tracking-wide tabular-nums")}>
          <span className="sr-only">{t("Student ID", "អត្តលេខនិស្សិត")}</span>
          {formatCardId(student.student_code)}
        </span>
      </div>
      <div className="mt-2.5 mb-3 px-1">
        <p className="text-sm leading-[1.7] text-(--app-on-muted)">{t("Hello,", "សួស្តី,")}</p>
        <h2 id="student-name" className="truncate text-[21px] leading-[1.6] font-bold text-(--app-on) lg:text-2xl">
          {t(student.name_en, student.name_kh || student.name_en)}
        </h2>
      </div>
      {children}
    </section>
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
          "group relative flex min-h-[84px] w-full items-center gap-3.5 overflow-hidden rounded-[24px] p-3.5 text-left text-(--app-on) transition-transform duration-200 ease-out",
          "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-bg",
          !busy && "active:scale-[0.98]",
          dragging && "outline-2 outline-offset-[-6px] outline-(--app-on) outline-dashed",
          done && !busy ? "bg-(--app-mint)" : "bg-(--app-butter)",
        )}
      >
        <span className="grid size-[52px] shrink-0 place-items-center rounded-full bg-white/60">
          {busy ? <LoadingSpinner size={22} label={null} /> : done ? <CircleCheck size={24} aria-hidden="true" /> : <Camera size={24} aria-hidden="true" />}
        </span>

        <span className="min-w-0 flex-1">
          <span className="block text-[17px] leading-[1.6] font-bold max-[359px]:text-[15px]">{title}</span>
          <span className="block text-sm leading-[1.6] text-(--app-on-muted)">{hint}</span>
        </span>

        {!busy && (
          <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-(--app-on) text-white transition-transform duration-200 group-hover:translate-x-0.5">
            <ArrowRight size={20} />
          </span>
        )}

        {/* Thin moving line along the bottom while the photo is prepared and uploaded. */}
        {busy && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1 animate-pulse bg-(--app-on)" />}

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
        <p className="px-1 text-center text-sm leading-[1.7] text-fg-muted">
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
  const look = { warning: "bg-(--app-peach)", success: "bg-(--app-mint)", info: "bg-(--app-butter)" }[tone];
  return (
    <div role="status" className={cn("flex min-h-[84px] w-full items-center gap-3.5 rounded-[24px] p-3.5 text-(--app-on)", look)}>
      <span className="grid size-[52px] shrink-0 place-items-center rounded-full bg-white/60">
        <NoticeIcon size={24} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] leading-[1.6] font-bold max-[359px]:text-[15px]">{title}</span>
        <span className="block text-sm leading-[1.7] text-(--app-on-muted)">{children}</span>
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

/** The Registrar's Office's photo rules: it refuses photos that break them. ✓ = what the photo must be, ✕ = what is refused. */
function PhotoRules() {
  const { t } = usePublicLang();
  const rules: { ok: boolean; text: string }[] = [
    { ok: true, text: t("Sharp, clear, high quality", "រូបថតច្បាស់ មិនព្រិល គុណភាពខ្ពស់") },
    { ok: true, text: t("Coat, white background", "ពាក់អាវធំ ផ្ទៃខាងក្រោយពណ៌ស") },
    { ok: false, text: t("No glasses, no dyed hair", "មិនពាក់វ៉ែនតា មិនលាបពណ៌សក់") },
    { ok: false, text: t("No Photoshop or AI", "មិនកែរូបដោយ Photoshop ឬ AI") },
    { ok: false, text: t("Not re-photographed from a phone screen", "មិនមែនជារូបថតដែលថតចម្លងពីអេក្រង់ទូរស័ព្ទ") },
  ];
  return (
    <section className={cn(STUDENT_CARD, "py-3.5")} aria-labelledby="photo-rules-heading">
      <h2 id="photo-rules-heading" className="text-[17px] leading-[1.7] font-bold">
        {t("Photo guidelines", "លក្ខខណ្ឌរូបថត")}
      </h2>
      <p className="text-sm leading-[1.7] text-fg-muted">{t("Other photos are refused", "រូបថតផ្សេងពីនេះនឹងត្រូវបដិសេធ")}</p>
      <ul className="mt-2.5 space-y-2">
        {rules.map(({ ok, text }) => {
          const Mark = ok ? Check : X;
          return (
            <li key={text} className="flex items-start gap-3 text-[15px] leading-[1.7]">
              <span className={cn("mt-px grid size-6 shrink-0 place-items-center rounded-full text-(--app-on)", ok ? "bg-(--app-mint)" : "bg-(--app-pink)")}>
                <Mark size={14} strokeWidth={3} aria-hidden="true" />
              </span>
              <span className="sr-only">{ok ? t("Required:", "ត្រូវមាន៖") : t("Not allowed:", "មិនអនុញ្ញាត៖")}</span>
              <span className="min-w-0 break-words">{text}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Opens the office's Telegram. `cardInvalid`: a dropped-out, deferred... student (decided by the server) has to ask the office first. */
function OfficeLink({ cardInvalid = false }: { cardInvalid?: boolean }) {
  const { t } = usePublicLang();
  const telegram = useOfficeTelegram();
  return (
    <a
      href={telegram.url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn("flex min-h-[76px] items-center gap-3.5 rounded-[24px] p-3.5 transition-transform duration-200 active:scale-[0.98]", cardInvalid ? "bg-(--app-peach) text-(--app-on)" : "border border-border bg-surface")}
    >
      <span className={cn("grid size-12 shrink-0 place-items-center rounded-full text-(--app-on)", cardInvalid ? "bg-white/60" : "bg-(--app-peach)")}>
        <Send size={21} aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block text-base leading-[1.6] font-bold">
          {cardInvalid ? t("Card not valid? Contact the Registrar's Office", "កាតមិនមានសុពលភាព? សូមទំនាក់ទំនងការិយាល័យសិក្សា") : t("Contact the Registrar's Office", "ទំនាក់ទំនងការិយាល័យសិក្សា")}
        </span>
        <span className={cn("block text-sm leading-[1.7] tabular-nums", cardInvalid ? "text-(--app-on-muted)" : "text-fg-muted")}>Telegram {telegram.display}</span>
      </span>
    </a>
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
    <>
      <StudentHeader title={t("ID card photo", "រូបថតកាតនិស្សិត")} />
      <StudentBody nav>
        <div className="space-y-4" role="status" aria-label={t("Loading your card…", "កំពុងផ្ទុកកាតរបស់អ្នក…")}>
          <Skeleton className="h-[360px] rounded-[28px]" />
          <Skeleton className="h-[84px] rounded-[24px]" />
        </div>
      </StudentBody>
    </>
  );
}

/** The student chose to leave: they are done, instead of the sign-in form again. */
function SignedOut({ onSignIn }: { onSignIn: () => void }) {
  const { t } = usePublicLang();
  return (
    <>
      <StudentHeader title={t("ID card photo", "រូបថតកាតនិស្សិត")} />
      <StudentBody nav>
        <StudentNote
          icon={CircleCheck}
          title={t("You are signed out", "អ្នកបានចាកចេញរួចហើយ")}
          action={
            <Button type="button" className={STUDENT_BUTTON} onClick={onSignIn}>
              {t("Sign in again", "ចូលម្តងទៀត")}
            </Button>
          }
        >
          {t("You can close this page now.", "អ្នកអាចបិទទំព័រនេះបាន។")}
        </StudentNote>
      </StudentBody>
    </>
  );
}

/** What went wrong, and what the student can do. */
function Notice({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-[20px] bg-(--st-stop) px-4 py-3 text-[15px] leading-[1.7] text-(--st-stop-fg)">
      <TriangleExclamationPoint size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        {title && <p className="font-bold">{title}</p>}
        {children}
      </div>
    </div>
  );
}
