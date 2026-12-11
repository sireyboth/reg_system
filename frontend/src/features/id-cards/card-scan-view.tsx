"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, IdCard as IdCardIcon } from "@/components/icons";
import { Card } from "@/components/ui";
import { appConfig } from "@/config/app";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { publicCardApi, type PublicStudent } from "./api";
import { CARD_WIDTH_MM, formatCardId, IdCard } from "./id-card";

/** CSS pixels per millimetre. */
const PX_PER_MM = 96 / 25.4;

/**
 * The page a scanned ID card QR code opens: the full card as printed, with the student's details,
 * so a guard or teacher can check the card in front of them.
 */
export function CardScanView({ token }: { token: string }) {
  const [card, setCard] = useState<PublicStudent | null>(null);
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
      ) : (
        <>
          <p role="status" className="flex items-center justify-center gap-2 rounded-md bg-success-soft px-3 py-2 text-sm font-medium text-success-soft-fg">
            <CircleCheck size={16} aria-hidden="true" /> Registered student · ID {formatCardId(card.student_code)}
          </p>
          <div ref={box} className="flex w-full min-w-0 justify-center overflow-hidden">
            <IdCard card={card} scale={scale} />
          </div>
        </>
      )}
    </div>
  );
}
