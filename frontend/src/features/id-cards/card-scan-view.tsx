"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, CircleX, IdCard as IdCardIcon } from "@/components/icons";
import { Card } from "@/components/ui";
import { appConfig } from "@/config/app";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { publicCardApi, type CardScanResult } from "./api";
import { CARD_WIDTH_MM, formatCardId, IdCard } from "./id-card";

/** CSS pixels per millimetre. */
const PX_PER_MM = 96 / 25.4;

/**
 * The page a scanned ID card QR code opens. While the student is active on the main list (in a major,
 * shift and campus) it shows the full card as printed, so a guard or teacher can check the card in
 * front of them. Otherwise it shows "Expired" and no details.
 */
export function CardScanView({ token }: { token: string }) {
  const [card, setCard] = useState<CardScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1.6);

  useEffect(() => {
    let cancelled = false;
    publicCardApi
      .get(token)
      .then((data) => !cancelled && setCard(data))
      .catch((err) => !cancelled && setError(err instanceof ApiError && err.status === 404 ? "This ID card could not be found. It may be fake or no longer valid." : getErrorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Fit the card to the width available (phones in portrait).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(2, el.clientWidth / (CARD_WIDTH_MM * PX_PER_MM)));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [card]);

  return (
    <div className="w-full min-w-0 space-y-5">
      <div className="text-center">
        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-xl bg-primary text-primary-fg">
          <IdCardIcon size={24} aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Student ID card</h1>
        <p className="mt-1.5 text-sm text-fg-muted">{appConfig.name}</p>
      </div>

      {error ? (
        <Card>
          <p role="alert" className="py-4 text-center text-sm text-danger">{error}</p>
        </Card>
      ) : !card ? (
        <Card>
          <p className="py-6 text-center text-sm text-fg-muted">Checking the card…</p>
        </Card>
      ) : card.status === "expired" ? (
        <Card>
          <div role="alert" className="flex flex-col items-center gap-2 py-6 text-center">
            <CircleX size={40} className="text-danger" aria-hidden="true" />
            <p className="text-2xl font-bold tracking-wide text-danger uppercase">Expired</p>
            <p className="text-sm text-fg-muted">
              ID {formatCardId(card.student_code)} is not an active student this semester. This card is no longer valid.
            </p>
          </div>
        </Card>
      ) : (
        <>
          <p role="status" className="flex items-center justify-center gap-2 rounded-md bg-success-soft px-3 py-2 text-sm font-medium text-success-soft-fg">
            <CircleCheck size={16} aria-hidden="true" /> Active student · ID {formatCardId(card.card.student_code)}
          </p>
          <div ref={box} className="flex w-full min-w-0 justify-center overflow-hidden">
            <IdCard card={card.card} scale={scale} />
          </div>
          <dl className="grid grid-cols-3 gap-2 text-center text-sm">
            {[
              ["Major", card.card.major?.name_en],
              ["Shift", card.card.shift?.name_en],
              ["Campus", card.card.campus?.name_en],
            ].map(([label, value]) => (
              <div key={label} className="rounded-md border border-border bg-surface px-2 py-2">
                <dt className="text-xs text-fg-muted">{label}</dt>
                <dd className="mt-0.5 font-medium">{value ?? "—"}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  );
}
