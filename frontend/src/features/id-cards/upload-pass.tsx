"use client";

import { Check, X } from "@/components/icons";
import { Badge, Button, Input, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { dayStart } from "@/lib/utils";
import { idCardsApi, type IdCardData } from "./api";

/** How long a special upload stays enabled when an admin switches it on (the date can be changed after). */
export const UPLOAD_PASS_DAYS = 7;

const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/** "2026-12-29" in this browser's time zone, `days` from today. */
function dayFromToday(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localDay(d);
}

function localDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The last day a special upload covers: it ends at the start of the next day. */
function lastDay(until: string): Date {
  return new Date(new Date(until).getTime() - 1);
}

/**
 * Turns a student's special upload on (to the end of `day`, default UPLOAD_PASS_DAYS from today) or off,
 * with a toast. Shared by the switch on the card and the row action in the list.
 */
export function useUploadPass(onSaved: (card: IdCardData) => void) {
  const toast = useToast();
  return useAsyncAction(
    ({ card, day }: { card: IdCardData; day: string | null }) => idCardsApi.setUploadPass(card.id, day ? dayStart(day, true) : null),
    {
      onSuccess: (next) => {
        toast.success(next.upload_pass_until ? "Photo upload enabled" : "Photo upload disabled", {
          description: next.upload_pass_until
            ? `${next.name_en} can upload one photo until the end of ${dayFormat.format(lastDay(next.upload_pass_until))}.`
            : `${next.name_en} follows the normal upload rules again.`,
        });
        onSaved(next);
      },
      onError: (err) => toast.error("Could not change the photo upload", { description: getErrorMessage(err) }),
    },
  );
}

/** Default last day when an admin switches a special upload on. */
export const defaultPassDay = () => dayFromToday(UPLOAD_PASS_DAYS);

/** "Jan 1, 2027": the last day a special upload covers. */
export const passDayLabel = (until: string) => dayFormat.format(lastDay(until));

/** Small badge for a student who may upload outside the normal rules. */
export function UploadPassBadge({ until }: { until: string }) {
  return (
    <Badge tone="info" dot className="shrink-0">
      Upload enabled until {dayFormat.format(lastDay(until))}
    </Badge>
  );
}

/**
 * Special case, on the student's card: one button that lets this one student upload a photo on the
 * portal even while uploads are closed, outside the collection dates or during their 24-hour wait (e.g.
 * they missed the period, or sent a wrong photo and must fix it now). Green "Enable" turns it on for
 * UPLOAD_PASS_DAYS; while on, the last day can be changed and red "Disable" turns it off. One upload, or
 * the end of that day, turns it off by itself.
 */
export function UploadPassSwitch({ card, onSaved }: { card: IdCardData; onSaved: (card: IdCardData) => void }) {
  const pass = useUploadPass(onSaved);
  const on = !!card.upload_pass_until;
  const today = dayFromToday(0);

  return (
    <div className={cn("flex flex-col gap-3 rounded-xl border px-4 py-3", on ? "border-success/30 bg-success-soft/50" : "border-border bg-surface-muted/40")}>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Photo upload for this student</p>
        <p className="text-xs text-fg-muted">
          {on ? "Enabled: this student can upload one photo now, even if uploads are closed." : "Special case: let only this student upload one photo, even when uploads are closed."}
        </p>
      </div>
      {on && (
        <Input
          aria-label="Last day this student can upload"
          type="date"
          value={localDay(lastDay(card.upload_pass_until!))}
          min={today}
          max={dayFromToday(90)}
          disabled={pass.pending}
          onChange={(e) => e.target.value >= today && void pass.run({ card, day: e.target.value })}
        />
      )}
      {on ? (
        <Button variant="danger" leftIcon={X} loading={pass.pending} onClick={() => void pass.run({ card, day: null })} className="shrink-0">
          Disable upload
        </Button>
      ) : (
        <Button
          leftIcon={Check}
          loading={pass.pending}
          onClick={() => void pass.run({ card, day: defaultPassDay() })}
          className="shrink-0 bg-success text-white hover:bg-success/90"
        >
          Enable upload
        </Button>
      )}
    </div>
  );
}

/** Whether the student used up their portal sign-ins (the portal then refuses to sign them in). */
export const signInBlocked = (card: IdCardData) => !!card.portal_sign_ins && card.portal_sign_ins.used >= card.portal_sign_ins.limit;

const resetFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Lets a student who used up their portal sign-ins sign in again, with a toast. */
export function useResetSignIns(onSaved: (card: IdCardData) => void) {
  const toast = useToast();
  return useAsyncAction((card: IdCardData) => idCardsApi.resetSignIns(card.id), {
    onSuccess: (next) => {
      toast.success("Sign-in allowed again", {
        description: `${next.name_en} can sign in to the ID card page ${next.portal_sign_ins?.limit ?? 3} more times.`,
      });
      onSaved(next);
    },
    onError: (err) => toast.error("Could not allow sign-in", { description: getErrorMessage(err) }),
  });
}

/** The same for many ticked students at once. */
export function useResetManySignIns(onSaved: () => void) {
  const toast = useToast();
  return useAsyncAction((ids: number[]) => idCardsApi.resetManySignIns(ids), {
    onSuccess: ({ count }) => {
      toast.success("Sign-in allowed again", { description: `${count} student${count === 1 ? "" : "s"} can sign in to the ID card page again.` });
      onSaved();
    },
    onError: (err) => toast.error("Could not allow sign-in", { description: getErrorMessage(err) }),
  });
}

/**
 * On the student's card: how many of their portal sign-ins are used. Each student ID may sign in a few
 * times (3); then the portal refuses until 12 hours after the last sign-in, or until an admin allows it here.
 */
export function SignInLimitPanel({ card, onSaved }: { card: IdCardData; onSaved: (card: IdCardData) => void }) {
  const reset = useResetSignIns(onSaved);
  if (!card.portal_sign_ins) return null;
  const { used, limit, resets_at } = card.portal_sign_ins;
  const blocked = used >= limit;

  return (
    <div className={cn("flex flex-col gap-3 rounded-xl border px-4 py-3", blocked ? "border-danger/30 bg-danger-soft/50" : "border-border bg-surface-muted/40")}>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          Sign-ins to the ID card page
          <Badge tone={blocked ? "danger" : used > 0 ? "warning" : "neutral"}>
            {used} of {limit} used
          </Badge>
        </p>
        <p className="text-xs text-fg-muted">
          {blocked
            ? `Blocked${resets_at ? ` until ${resetFormat.format(new Date(resets_at))}, then it opens by itself` : ""}. Allow it now if they need it sooner.`
            : `Each student ID can sign in ${limit} times. The count starts again 12 hours after the last sign-in. Refreshing the page does not count.`}
        </p>
      </div>
      {blocked && (
        <Button leftIcon={Check} loading={reset.pending} onClick={() => void reset.run(card)} className="shrink-0 bg-success text-white hover:bg-success/90">
          Allow sign-in again
        </Button>
      )}
    </div>
  );
}
