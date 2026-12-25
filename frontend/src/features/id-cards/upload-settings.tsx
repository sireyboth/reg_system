"use client";

import { useState } from "react";
import { CalendarDays, Camera, Lock } from "@/components/icons";
import { Badge, Button, Input, Skeleton, Switch, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { dayStart } from "@/lib/utils";
import { idCardsApi, type IdCardSettings } from "./api";

const changedFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/** "2026-12-19" in this browser's time zone, for a date input. */
function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The days picked on screen for a saved period: `closes_at` is the start of the day after the last day. */
function periodDays(settings: IdCardSettings) {
  return {
    from: settings.opens_at ? localDay(new Date(settings.opens_at)) : "",
    to: settings.closes_at ? localDay(new Date(new Date(settings.closes_at).getTime() - 1)) : "",
  };
}

/** Why the portal does or does not take photos now, for the badge and the line under the title. */
function uploadStatus(settings: IdCardSettings, days: { from: string; to: string }) {
  if (!settings.student_uploads_open) {
    return { tone: "warning" as const, badge: "Closed", text: "Students cannot upload or change their photo. Staff can still change photos on the student form." };
  }
  if (!settings.accepting_now && settings.opens_at && new Date(settings.opens_at) > new Date()) {
    return { tone: "info" as const, badge: `Opens ${dayFormat.format(new Date(`${days.from}T00:00:00`))}`, text: "Students can sign in and download their card; photo uploads start on the opening day." };
  }
  if (!settings.accepting_now) {
    return { tone: "warning" as const, badge: "Period ended", text: "The collection period is over. Change or clear the dates to let students upload again." };
  }
  return {
    tone: "success" as const,
    badge: "Open",
    text: days.to
      ? `Students can upload or change their photo until the end of ${dayFormat.format(new Date(`${days.to}T00:00:00`))}.`
      : "Students can upload or change their photo on the public page.",
  };
}

/**
 * Opens or closes the public photo upload page. Closed: students can still sign in and download their
 * card but cannot send a new photo (staff still can, on the student form). Close it before a print run
 * so photos do not change after the list is made.
 *
 * Optionally a collection period: with the switch on, uploads open at the start of the first day and
 * close at the end of the last day (this browser's time zone). Either day may be left empty.
 */
export function StudentUploadSwitch({ canChange }: { canChange: boolean }) {
  const toast = useToast();
  const { data, loading, error, refetch } = useRequest((signal) => idCardsApi.settings(signal), "id-card-settings");
  const [saved, setSaved] = useState<IdCardSettings | null>(null);
  const settings = saved ?? data;
  const [editDates, setEditDates] = useState(false);
  // Days being edited; null = showing the saved period.
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);

  const update = useAsyncAction((next: Pick<IdCardSettings, "student_uploads_open" | "opens_at" | "closes_at">) => idCardsApi.updateSettings(next), {
    onSuccess: (next) => {
      setSaved(next);
      setDraft(null);
      toast.success(next.accepting_now ? "Student photo uploads are open" : "Student photo uploads are closed", {
        description: next.accepting_now
          ? "Students can upload their photo on the public page."
          : next.student_uploads_open && next.opens_at && new Date(next.opens_at) > new Date()
            ? `Uploads open on ${dayFormat.format(new Date(next.opens_at))}.`
            : "Students can still view and download their card, but cannot change their photo.",
      });
    },
    onError: (err) => toast.error("Could not save photo uploads", { description: getErrorMessage(err) }),
  });

  if (error) {
    return (
      <div className="idc-glass mb-5 flex items-center justify-between gap-3 p-4">
        <p className="text-sm text-fg-muted">Could not load the photo upload setting. {getErrorMessage(error)}</p>
        <Button size="sm" variant="outline" onClick={refetch}>
          Try again
        </Button>
      </div>
    );
  }
  if (loading && !settings) return <Skeleton className="mb-5 h-[84px] w-full rounded-[18px]" />;
  if (!settings) return null;

  const savedDays = periodDays(settings);
  const days = draft ?? savedDays;
  const changed = days.from !== savedDays.from || days.to !== savedDays.to;
  const badDays = !!days.from && !!days.to && days.to < days.from;
  const status = uploadStatus(settings, savedDays);
  const open = settings.accepting_now;
  const showDates = editDates || changed;
  const Icon = open ? Camera : Lock;
  const setDay = (key: "from" | "to", value: string) => setDraft({ ...days, [key]: value });
  const save = (switchOn: boolean, period = days) =>
    void update.run({
      student_uploads_open: switchOn,
      opens_at: period.from ? dayStart(period.from) : null,
      closes_at: period.to ? dayStart(period.to, true) : null,
    });

  return (
    <section aria-label="Student photo uploads" className="idc-glass mb-5 flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className={open ? "grid size-10 shrink-0 place-items-center rounded-xl bg-success-soft text-success-soft-fg" : "grid size-10 shrink-0 place-items-center rounded-xl bg-warning-soft text-warning-soft-fg"}>
            <Icon size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 font-semibold">
              Student photo uploads
              <Badge tone={status.tone} dot>
                {status.badge}
              </Badge>
            </p>
            <p className="text-sm text-fg-muted">{status.text}</p>
            <p className="mt-0.5 text-xs text-fg-muted">
              Each student can change their photo once every 24 hours.
              {settings.updated_at && (
                <>
                  {" "}Last changed {changedFormat.format(new Date(settings.updated_at))}
                  {settings.updated_by ? ` by ${settings.updated_by}` : ""}.
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <Button size="sm" variant="outline" leftIcon={CalendarDays} aria-expanded={showDates} onClick={() => setEditDates(!showDates)} disabled={changed}>
            {savedDays.from || savedDays.to ? "Dates set" : "Set dates"}
          </Button>
          {canChange ? (
            <Switch
              className="shrink-0"
              label={<span className="sr-only">Allow students to upload photos</span>}
              checked={settings.student_uploads_open}
              loading={update.pending}
              disabled={changed}
              onChange={(next) => save(next, savedDays)}
            />
          ) : (
            <p className="shrink-0 text-xs text-fg-muted">Only staff who may update ID cards can change this.</p>
          )}
        </div>
      </div>

      {/* Collection period: e.g. open from 5 Jan to 20 Jan, then cards go to print. */}
      {showDates && (
        <div className="flex flex-col gap-3 border-t border-border/70 pt-4 sm:flex-row sm:items-end">
          <div className="grid flex-1 gap-3 sm:grid-cols-2">
            <Input
              label="Open from"
              type="date"
              value={days.from}
              max={days.to || undefined}
              disabled={!canChange || update.pending}
              hint={days.from ? undefined : "Empty: open now"}
              onChange={(e) => setDay("from", e.target.value)}
            />
            <Input
              label="Open until (last day)"
              type="date"
              value={days.to}
              min={days.from || undefined}
              disabled={!canChange || update.pending}
              hint={days.to ? undefined : "Empty: no end date"}
              error={badDays ? "The last day must be on or after the first day." : undefined}
              onChange={(e) => setDay("to", e.target.value)}
            />
          </div>
          {canChange && (
            <div className="flex shrink-0 gap-2 sm:mb-6">
              {changed ? (
                <Button variant="outline" onClick={() => setDraft(null)} disabled={update.pending}>
                  Cancel
                </Button>
              ) : (
                (savedDays.from || savedDays.to) && (
                  <Button variant="outline" onClick={() => save(settings.student_uploads_open, { from: "", to: "" })} loading={update.pending}>
                    Clear dates
                  </Button>
                )
              )}
              <Button leftIcon={CalendarDays} onClick={() => save(settings.student_uploads_open)} disabled={!changed || badDays} loading={update.pending && changed}>
                Save dates
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
