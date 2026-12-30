"use client";

import { useEffect, useState } from "react";
import { Camera, Check, FileText, Maximize2, Pencil, Printer } from "@/components/icons";
import { Button, IconButton, Modal, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { idCardsApi, type IdCardData } from "./api";
import { prepareCardPhoto } from "./check-photo";
import { canOutput, OutputPanel } from "./card-output";
import { CardPreview, FullScreenCard, InvalidCardNotice, MissingPhotoNotice } from "./card-preview";
import { CardStatusBadge } from "./card-tile";
import { ProgramLabel } from "./card-program";
import { formatCardId } from "./id-card";
import { PhotoError } from "./shrink-photo";
import { SignInLimitPanel, UploadPassSwitch } from "./upload-pass";

type Props = {
  onClose: () => void;
  /** Upload a photo, enable the student's own upload, allow sign-in or printing again (id-cards.update). */
  canManage: boolean;
  /** Open the student form (students.update). */
  canEditStudent: boolean;
  canPrint: boolean;
  pdfBusy: boolean;
  onPrint: (card: IdCardData) => void;
  onPdf: (card: IdCardData) => void;
  onEdit: (card: IdCardData) => void;
  /** The card as the server returned it after a change made here. */
  onChanged: (card: IdCardData) => void;
  /** After the card was allowed to be printed and exported again. */
  onAllowed: () => void;
  /** Name of the card's semester status (card.term_status), e.g. "Dropout". */
  statusName: (code: string | null) => string;
};

/** Everything staff do with one ID card, opened by clicking it in the list. */
export function CardManageModal({ card, ...props }: Props & { card: IdCardData | null }) {
  // Keyed by student, so a chosen photo can never carry over to another student's card.
  return card && <CardManager key={card.id} card={card} {...props} />;
}

function CardManager({ card, onClose, canManage, canEditStudent, canPrint, pdfBusy, onPrint, onPdf, onEdit, onChanged, onAllowed, statusName }: Props & { card: IdCardData }) {
  const toast = useToast();
  const [fullScreen, setFullScreen] = useState(false);
  // A chosen photo is first shown on the card; nothing is sent until Save photo.
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (picked) return () => URL.revokeObjectURL(picked.url);
  }, [picked]);

  // The saved photo whose link did not load (file missing from storage, or no connection).
  const [brokenPhoto, setBrokenPhoto] = useState<string | null>(null);

  const prepare = useAsyncAction(prepareCardPhoto, {
    onSuccess: (file) => setPicked({ file, url: URL.createObjectURL(file) }),
    onError: (err) => setPhotoError(err instanceof PhotoError ? err.message : "This photo could not be opened. Please choose a JPG or PNG image."),
  });
  const upload = useAsyncAction((file: File) => idCardsApi.uploadPhoto(card.id, file), {
    onSuccess: (next) => {
      setPicked(null);
      toast.success("Photo saved", { description: `The ID card of ${next.name_en} now shows the new photo.` });
      onChanged(next);
    },
    onError: (err) => setPhotoError(getErrorMessage(err)),
  });
  const busy = prepare.pending || upload.pending;
  const pick = (file: File | undefined) => {
    if (!file || busy) return;
    setPhotoError(null);
    void prepare.run(file);
  };

  const shown = picked ? { ...card, photo_url: picked.url } : card;
  const status = card.term_status ? statusName(card.term_status) : undefined;

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!upload.pending}
      title={card.name_en}
      description={`Student ID ${formatCardId(card.student_code)}${card.name_kh ? ` · ${card.name_kh}` : ""}`}
      size="xl"
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:justify-end">
          {canEditStudent && (
            <Button variant="outline" leftIcon={Pencil} disabled={busy} onClick={() => onEdit(card)} className="col-span-2 sm:col-span-1 sm:mr-auto">
              Edit student
            </Button>
          )}
          {canPrint && (
            <>
              {/* Off while a new photo is waiting: the print would still show the old one. */}
              <Button variant="outline" leftIcon={FileText} disabled={!canOutput(card) || !!picked} loading={pdfBusy} loadingText="Making PDF…" onClick={() => onPdf(card)}>
                PDF
              </Button>
              <Button leftIcon={Printer} disabled={!canOutput(card) || !!picked} onClick={() => onPrint(card)}>
                Print card
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className="grid gap-5 md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          <div
            className={cn("idc-stage relative p-3 sm:p-5", dragging && "ring-2 ring-primary")}
            onDragOver={(e) => {
              if (!canManage) return;
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              if (!canManage) return;
              e.preventDefault();
              setDragging(false);
              pick(e.dataTransfer.files[0]);
            }}
          >
            <CardPreview card={shown} onPhotoError={setBrokenPhoto} />
            <IconButton icon={Maximize2} label="View full screen" size="sm" onClick={() => setFullScreen(true)} className="absolute right-2 top-2 bg-surface/90 shadow-sm" />
          </div>

          {canManage && (
            <div className="space-y-2">
              {picked ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 basis-40 text-sm">
                    <span className="font-semibold">Check the new photo.</span> <span className="text-fg-muted">It is not saved yet.</span>
                  </p>
                  <Button variant="outline" disabled={upload.pending} onClick={() => { setPicked(null); setPhotoError(null); }}>
                    Cancel
                  </Button>
                  <Button leftIcon={Check} loading={upload.pending} loadingText="Saving…" onClick={() => void upload.run(picked.file)}>
                    Save photo
                  </Button>
                </div>
              ) : (
                <label className="idc-drop flex min-h-14 cursor-pointer items-center justify-center gap-2.5 px-4 py-3 text-center text-sm focus-within:ring-2 focus-within:ring-ring">
                  <Camera size={18} className="shrink-0 text-primary" aria-hidden="true" />
                  <span>
                    <span className="font-semibold">{prepare.pending ? "Checking photo…" : card.photo_url ? "Change photo" : "Upload photo"}</span>
                    <span className="hidden text-fg-muted sm:inline"> or drop an image on the card</span>
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    disabled={busy}
                    onChange={(e) => {
                      pick(e.target.files?.[0]);
                      e.target.value = ""; // so the same file can be chosen again
                    }}
                  />
                </label>
              )}
              {photoError && (
                <p role="alert" className="text-sm text-danger">
                  <span className="font-semibold">Photo not saved.</span> {photoError}
                </p>
              )}
            </div>
          )}

          {brokenPhoto && brokenPhoto === shown.photo_url && (
            <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-3 text-sm text-danger-soft-fg">
              <span className="font-semibold">The saved photo did not load.</span> Check your connection and reload the page. If it still does not show, its file is missing{canManage ? ": upload the photo again." : "."}
            </p>
          )}
          {!card.card_valid && <InvalidCardNotice statusName={status} />}
          {card.card_valid && !shown.photo_url && <MissingPhotoNotice canUpload={canManage} />}
        </div>

        <div className="min-w-0 space-y-3">
          <dl className="divide-y divide-border rounded-xl border border-border px-4 text-sm">
            <Detail label="Card">
              <span className="flex flex-wrap justify-end gap-1.5">
                <CardStatusBadge card={card} statusName={status} />
              </span>
            </Detail>
            <Detail label="This semester">{status ?? "None"}</Detail>
            <Detail label="Program">
              <ProgramLabel program={card.design} />
            </Detail>
            <Detail label="Major">{card.major?.name_en ?? "—"}</Detail>
            <Detail label="Campus">{card.campus?.name_en ?? "—"}</Detail>
            <Detail label="Shift">{card.shift?.name_en ?? "—"}</Detail>
            <Detail label="Batch">{card.batch?.code ?? card.batch?.name_en ?? "—"}</Detail>
          </dl>
          <OutputPanel card={card} canAllow={canManage} onSaved={onAllowed} />
          {canManage && <UploadPassSwitch card={card} onSaved={onChanged} />}
          {canManage && <SignInLimitPanel card={card} onSaved={onChanged} />}
        </div>
      </div>

      {fullScreen && <FullScreenCard card={shown} onClose={() => setFullScreen(false)} />}
    </Modal>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <dt className="shrink-0 text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-right font-medium">{children}</dd>
    </div>
  );
}
