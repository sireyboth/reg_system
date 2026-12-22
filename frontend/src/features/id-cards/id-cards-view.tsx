"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, Camera, Check, ChevronDown, Download, Eye, FileSpreadsheet, FileText, IdCard as IdCardIcon, Lock, Maximize2, Pencil, Printer, Search, X } from "@/components/icons";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Input,
  DataTable,
  Dropdown,
  EmptyState,
  PageContainer,
  PageHeader,
  Pagination,
  RowActions,
  SearchInput,
  Skeleton,
  Switch,
  Tabs,
  useToast,
  type DataTableColumn,
  type SortState,
} from "@/components/ui";
import { SharePublicLink } from "@/components/public";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { dayStart } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { ChoiceSelect, optionName, toOptions, useLookups } from "@/features/students/shared";
import { idCardsApi, MAX_PRINT_CARDS, PUBLIC_PHOTO_PATH, type IdCardData, type IdCardFilters, type IdCardSettings } from "./api";
import { CardPreview, CardReviewModal, InvalidCardNotice, isPrintable, MissingPhotoNotice } from "./card-preview";
import { formatCardId, PrintSheet } from "./id-card";
import { PdfExport } from "./pdf-export";
import { defaultPassDay, signInBlocked, SignInLimitPanel, UploadPassBadge, UploadPassSwitch, useResetSignIns, useUploadPass } from "./upload-pass";

type Mode = "individual" | "setup";
const PAGE_SIZE = 20;
const FILTER_KEYS = ["campus_id", "faculty_id", "major_id", "batch_id", "shift_id", "year_level", "semester", "has_photo", "card_valid"] as const;

export function IdCardsView() {
  const params = useSearchParams();
  const toast = useToast();
  const { can } = useAuth();
  const [mode, setMode] = useState<Mode>(params.get("tab") === "setup" ? "setup" : "individual");
  const [printCards, setPrintCards] = useState<IdCardData[] | null>(null);
  const donePrinting = useCallback(() => setPrintCards(null), []);
  const [pdfCards, setPdfCards] = useState<IdCardData[] | null>(null);
  const pdfDone = useCallback(
    (count: number) => {
      setPdfCards(null);
      toast.success("Printing PDF downloaded", { description: `Student list and ${count} card${count === 1 ? "" : "s"} for the print house, 4 per page` });
    },
    [toast],
  );
  const pdfFailed = useCallback(
    (err: unknown) => {
      setPdfCards(null);
      toast.error("Could not make the PDF", { description: getErrorMessage(err) });
    },
    [toast],
  );

  const canPrint = can("id-cards.export");

  /**
   * A card is only printed (or put in a PDF) when it is valid (the student studies this semester:
   * not dropped out, deferred...) and the student has a photo. Leaves out the others and says how
   * many; returns null when none is left.
   */
  const onlyPrintable = (cards: IdCardData[]): IdCardData[] | null => {
    const ready = cards.filter(isPrintable);
    const invalid = cards.filter((c) => !c.card_valid).length;
    const noPhoto = cards.filter((c) => c.card_valid && !c.photo_url).length;
    if (ready.length === 0) {
      toast.error("No cards to print", {
        description: invalid > 0 && noPhoto === 0
          ? "These cards are not valid: the students dropped out, deferred or are not studying this semester."
          : "Cards are printed only for students who are studying this semester and have a photo.",
      });
      return null;
    }
    const left = [
      invalid > 0 ? `${invalid} not valid (dropped out, deferred…)` : null,
      noPhoto > 0 ? `${noPhoto} without a photo` : null,
    ].filter(Boolean);
    if (left.length > 0) {
      toast.warning(`${invalid + noPhoto} student${invalid + noPhoto === 1 ? "" : "s"} left out`, { description: `${left.join(", ")}: their cards are not printed.` });
    }
    return ready;
  };
  const print = (cards: IdCardData[]) => {
    const ready = onlyPrintable(cards);
    if (ready) setPrintCards(ready);
  };
  const exportPdf = (cards: IdCardData[]) => {
    const ready = onlyPrintable(cards);
    if (ready) setPdfCards(ready);
  };

  return (
    <PageContainer>
      <PageHeader
        title="ID Cards"
        description="Preview and print student ID cards from the student list. Photos come from the public upload page or from staff."
        actions={
          <SharePublicLink
            path={PUBLIC_PHOTO_PATH}
            copyLabel="Copy photo upload link"
            openLabel="Open upload page"
            copiedDescription="Send it to students so they can upload their own photo."
          />
        }
      />

      <StudentUploadSwitch canChange={can("id-cards.update")} />

      <Tabs<Mode>
        variant="segmented"
        label="How to export ID cards"
        value={mode}
        onChange={setMode}
        className="mb-5"
        items={[
          { value: "individual", label: "Individually", icon: Search },
          { value: "setup", label: "By academic setup", icon: IdCardIcon },
        ]}
      />

      {mode === "individual" ? (
        <Individual initialSearch={params.get("search") ?? ""} canPrint={canPrint} canEditStudent={can("students.update")} canGrantUpload={can("id-cards.update")} onPrint={print} onPdf={exportPdf} pdfBusy={!!pdfCards} />
      ) : (
        <BySetup
          canPrint={canPrint}
          canEditStudent={can("students.update")}
          canGrantUpload={can("id-cards.update")}
          onPrint={print}
          onPdf={exportPdf}
          pdfBusy={!!pdfCards}
        />
      )}

      {printCards && <PrintSheet cards={printCards} onDone={donePrinting} />}
      {pdfCards && (
        <PdfExport cards={pdfCards} onDone={pdfDone} onError={pdfFailed} />
      )}
    </PageContainer>
  );
}

// ---- Student photo uploads on / off -------------------------------------------------------------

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
function StudentUploadSwitch({ canChange }: { canChange: boolean }) {
  const toast = useToast();
  const { data, loading, error, refetch } = useRequest((signal) => idCardsApi.settings(signal), "id-card-settings");
  const [saved, setSaved] = useState<IdCardSettings | null>(null);
  const settings = saved ?? data;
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
      <Card className="mb-5 flex items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">Could not load the photo upload setting. {getErrorMessage(error)}</p>
        <Button size="sm" variant="outline" onClick={refetch}>
          Try again
        </Button>
      </Card>
    );
  }
  if (loading && !settings) return <Skeleton className="mb-5 h-[140px] w-full rounded-xl" />;
  if (!settings) return null;

  const savedDays = periodDays(settings);
  const days = draft ?? savedDays;
  const changed = days.from !== savedDays.from || days.to !== savedDays.to;
  const badDays = !!days.from && !!days.to && days.to < days.from;
  const status = uploadStatus(settings, savedDays);
  const open = settings.accepting_now;
  const Icon = open ? Camera : Lock;
  const setDay = (key: "from" | "to", value: string) => setDraft({ ...days, [key]: value });
  const save = (switchOn: boolean, period = days) =>
    void update.run({
      student_uploads_open: switchOn,
      opens_at: period.from ? dayStart(period.from) : null,
      closes_at: period.to ? dayStart(period.to, true) : null,
    });

  return (
    <Card className="mb-5 flex flex-col gap-4">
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

      {/* Collection period: e.g. open from 5 Jan to 20 Jan, then cards go to print. */}
      <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end">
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
    </Card>
  );
}

// ---- Individually: search by student ID --------------------------------------------------------

function Individual({
  initialSearch,
  canPrint,
  canEditStudent,
  canGrantUpload,
  onPrint,
  onPdf,
  pdfBusy,
}: {
  initialSearch: string;
  canPrint: boolean;
  /** Edit the student, including the ID card photo (on the student form). */
  canEditStudent: boolean;
  /** Give a student a special photo upload pass (id-cards.update). */
  canGrantUpload: boolean;
  onPrint: (cards: IdCardData[]) => void;
  onPdf: (cards: IdCardData[]) => void;
  pdfBusy: boolean;
}) {
  const router = useRouter();
  const lookups = useLookups();
  const statusName = (code: string | null) => optionName(lookups.data, "term_status", code);
  const [search, setSearch] = useState(initialSearch);
  const query = { search, per_page: 10 };
  const { data, loading, error, refetch } = useRequest((signal) => idCardsApi.list(query, signal), query, { enabled: search.length > 0 });

  const cards = search ? (data?.data ?? []) : [];
  const [reviewing, setReviewing] = useState<IdCardData | null>(null);

  return (
    <div className="space-y-5">
      <Card>
        <SearchInput
          className="sm:max-w-md"
          label="Search by student ID"
          placeholder="Enter student ID, e.g. ST0001"
          defaultValue={initialSearch}
          loading={loading && !!search}
          autoFocus
          onSearch={setSearch}
        />
        <p className="mt-2 text-xs text-fg-muted">Type a student ID (names also work). The card shows today&apos;s date as its issue date.</p>
      </Card>

      {!search ? (
        <EmptyState icon={Search} title="Search for a student" description="Enter a student ID above to preview and print their ID card." />
      ) : error ? (
        <EmptyState icon={X} title="Could not load students" description={getErrorMessage(error)} action={<Button onClick={refetch}>Try again</Button>} />
      ) : loading && cards.length === 0 ? (
        <div className="mx-auto w-full max-w-3xl">
          <Card className="space-y-4">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="aspect-[85.6/54] w-full rounded-2xl" />
          </Card>
        </div>
      ) : cards.length === 0 ? (
        <EmptyState icon={Search} title="No student found" description={`Nothing matches “${search}”.`} />
      ) : (
        // One match gets the full width; several sit two across on large screens.
        <div className={cards.length === 1 ? "mx-auto w-full max-w-3xl" : "grid gap-5 lg:grid-cols-2"}>
          {cards.map((card) => (
            <Card key={card.id} className="flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold">{card.name_en}</p>
                  <p className="truncate text-sm text-fg-muted">
                    <span className="font-mono tabular-nums">{formatCardId(card.student_code)}</span>
                    {card.major?.name_en ? ` · ${card.major.name_en}` : ""}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  {card.card_valid ? (
                    <Badge tone={card.photo_url ? "success" : "warning"} dot className="shrink-0">
                      {card.photo_url ? "Ready to print" : "No photo"}
                    </Badge>
                  ) : (
                    <Badge tone="danger" dot className="shrink-0">
                      Not valid
                    </Badge>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setReviewing(card)}
                aria-label={`View the ID card of ${card.name_en} larger`}
                className="group relative rounded-2xl bg-surface-muted p-3 outline-none transition-colors hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring sm:p-5"
              >
                <CardPreview card={card} />
                <span className="absolute right-2 top-2 inline-flex items-center gap-1.5 rounded-full bg-surface/90 px-2.5 py-1 text-xs font-medium text-fg-muted shadow-sm transition-colors group-hover:text-fg">
                  <Maximize2 size={13} aria-hidden="true" />
                  View larger
                </span>
              </button>

              {!card.card_valid && <InvalidCardNotice statusName={card.term_status ? statusName(card.term_status) : undefined} />}
              {card.card_valid && !card.photo_url && <MissingPhotoNotice canEdit={canEditStudent} />}

              {canGrantUpload && <UploadPassSwitch card={card} onSaved={refetch} />}
              {canGrantUpload && <SignInLimitPanel card={card} onSaved={refetch} />}

              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
                {canEditStudent && (
                  <Button variant="outline" leftIcon={Pencil} onClick={() => router.push(`/students/${card.id}/edit`)} className="col-span-2 sm:col-span-1">
                    Edit student
                  </Button>
                )}
                {canPrint && (
                  <>
                    <Button variant="outline" leftIcon={FileText} disabled={!isPrintable(card)} loading={pdfBusy} loadingText="Making PDF…" onClick={() => onPdf([card])}>
                      PDF
                    </Button>
                    <Button leftIcon={Printer} disabled={!isPrintable(card)} onClick={() => onPrint([card])}>
                      Print card
                    </Button>
                  </>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <CardReviewModal
        card={reviewing}
        onClose={() => setReviewing(null)}
        canPrint={canPrint}
        canEdit={canEditStudent}
        pdfBusy={pdfBusy}
        onPrint={(card) => onPrint([card])}
        onPdf={(card) => onPdf([card])}
        onEdit={(card) => router.push(`/students/${card.id}/edit`)}
        statusName={statusName}
      />
    </div>
  );
}

// ---- By academic setup: faculty / major / batch / shift / year / semester --------------------------

function BySetup({
  canPrint,
  canEditStudent,
  canGrantUpload,
  onPrint,
  onPdf,
  pdfBusy,
}: {
  canPrint: boolean;
  /** Edit the student, including the ID card photo (on the student form). */
  canEditStudent: boolean;
  /** Give a student a special photo upload pass (id-cards.update). */
  canGrantUpload: boolean;
  onPrint: (cards: IdCardData[]) => void;
  onPdf: (cards: IdCardData[]) => void;
  pdfBusy: boolean;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const lookups = useLookups();
  const L = lookups.data;
  const statusName = (code: string | null) => optionName(L, "term_status", code);

  const [filters, setFilters] = useState<IdCardFilters>(() => {
    const initial: IdCardFilters = {};
    for (const key of FILTER_KEYS) {
      const v = params.get(key);
      if (v) initial[key] = v;
    }
    return initial;
  });
  const [search, setSearch] = useState(params.get("search") ?? "");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState>(null);
  // Photo submission days as picked ("2026-12-19"); the API gets the exact instants in this browser's time zone.
  const [days, setDays] = useState({ from: "", to: "" });
  const setDay = (key: "from" | "to", value: string) => {
    setDays((d) => ({ ...d, [key]: value }));
    setPage(1);
  };
  const submitted: IdCardFilters = {
    uploaded_from: days.from ? dayStart(days.from) : undefined,
    uploaded_to: days.to ? dayStart(days.to, true) : undefined,
  };
  // Every filter the list, print-all, PDF and Excel share.
  const allFilters: IdCardFilters = { ...filters, ...submitted, search: search || undefined };

  const query = { ...allFilters, page, per_page: PAGE_SIZE, sort: sort?.key, direction: sort?.direction };
  const { data, loading, error, refetch } = useRequest((signal) => idCardsApi.list(query, signal), query);
  const uploadPass = useUploadPass(refetch);
  const resetSignIns = useResetSignIns(refetch);

  // Row actions: review, print, edit. The photo is changed on the student form (Edit student).
  // Removing photos and deleting students are deliberately not offered here.
  const [reviewing, setReviewing] = useState<IdCardData | null>(null);

  // Ticked rows, kept across pages. Any row can be ticked (Excel lists everyone); print and PDF
  // leave out the ticked students who have no photo yet.
  const [selected, setSelected] = useState<Map<number, IdCardData>>(() => new Map());
  const tickable = data?.data ?? [];
  const tickedOnPage = tickable.filter((r) => selected.has(r.id)).length;
  const toggle = (row: IdCardData, on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev);
      if (on) next.set(row.id, row);
      else next.delete(row.id);
      return next;
    });
  const togglePage = (on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev);
      for (const row of tickable) {
        if (on) next.set(row.id, row);
        else next.delete(row.id);
      }
      return next;
    });
  const selectedCards = [...selected.values()];
  // Only valid cards with a photo are printed; Excel lists everyone ticked.
  const selectedPrintable = selectedCards.filter(isPrintable).length;
  const hasSelection = selected.size > 0;

  const setFilter = (key: keyof IdCardFilters, value: string) => {
    setFilters((f) => {
      const next = { ...f, [key]: value || undefined };
      if (key === "faculty_id") next.major_id = undefined; // a major of another faculty would match nothing
      return next;
    });
    setPage(1);
  };

  const majors = useMemo(
    () => (L?.majors ?? []).filter((m) => !filters.faculty_id || String(m.faculty_id) === filters.faculty_id),
    [L, filters.faculty_id],
  );

  const total = data?.meta.total ?? 0;
  const active = Object.values(filters).filter(Boolean).length + (search ? 1 : 0) + (days.from ? 1 : 0) + (days.to ? 1 : 0);

  // Everything that matches the filters, for "print all" / "PDF of all": only students with a photo.
  const loadAll = useAsyncAction(
    async (target: "print" | "pdf") => {
      if (filters.has_photo === "0") throw new Error("The Photo filter is set to Missing: those students have no photo to print.");
      if (filters.card_valid === "0") throw new Error("The Card filter is set to Not valid: those cards are not printed.");
      // Only valid cards with a photo: dropped-out or deferred students are never printed.
      const all = await idCardsApi.list({ ...query, has_photo: "1", card_valid: "1", page: 1, per_page: MAX_PRINT_CARDS });
      if (all.meta.total === 0) throw new Error("No valid card with a photo matches these filters.");
      if (all.meta.total > MAX_PRINT_CARDS) {
        throw new Error(`${all.meta.total} valid cards with photos match. Narrow the filters to ${MAX_PRINT_CARDS} or fewer.`);
      }
      return { target, cards: all.data };
    },
    {
      onSuccess: ({ target, cards }) => (target === "print" ? onPrint(cards) : onPdf(cards)),
      onError: (err) => toast.error("Could not prepare cards", { description: getErrorMessage(err) }),
    },
  );

  const excel = useAsyncAction(
    (ids?: number[]) =>
      idCardsApi.exportExcel(ids ? { ids } : { ...allFilters, sort: sort?.key, direction: sort?.direction }),
    { onError: (err) => toast.error("Excel export failed", { description: getErrorMessage(err) }) },
  );

  const selectColumn: DataTableColumn<IdCardData>[] = [
    {
      key: "select",
      className: "w-10",
      header: (
        <Checkbox
          label={<span className="sr-only">Select every student on this page</span>}
          checked={tickable.length > 0 && tickedOnPage === tickable.length}
          indeterminate={tickedOnPage > 0 && tickedOnPage < tickable.length}
          disabled={tickable.length === 0}
          onCheckedChange={(on) => togglePage(on)}
        />
      ),
      cell: (row) => (
        // Ticking must not also click the row (which opens the card preview).
        <div onClick={(e) => e.stopPropagation()}>
          <Checkbox label={<span className="sr-only">Select {row.name_en}</span>} checked={selected.has(row.id)} onCheckedChange={(on) => toggle(row, on)} />
        </div>
      ),
    },
  ];

  const columns: DataTableColumn<IdCardData>[] = [
    // Ticking is for print / PDF / Excel, so only for users who may export.
    ...(canPrint ? selectColumn : []),
    {
      key: "student_code",
      header: "ID",
      sortable: true,
      className: "w-28",
      cell: (row) => <span className="font-mono text-xs font-medium tabular-nums">{row.student_code}</span>,
    },
    {
      key: "name_en",
      header: "Student",
      sortable: true,
      cell: (row) => (
        <div className="flex min-w-0 max-w-56 items-center gap-3">
          <Avatar name={row.name_en} src={row.photo_url ?? undefined} size="md" colorful className="shrink-0" />
          <div className="min-w-0">
            <p className="truncate font-medium">{row.name_en}</p>
            <p className="truncate text-xs text-fg-muted">{row.name_kh}</p>
          </div>
        </div>
      ),
    },
    {
      key: "major",
      header: "Major",
      hideBelow: "md",
      cell: (row) => (
        <div className="min-w-0 max-w-52">
          <p className="truncate">{row.major?.name_en}</p>
          <p className="truncate text-xs text-fg-muted">{row.faculty?.name_en}</p>
        </div>
      ),
    },
    {
      key: "campus",
      header: "Campus",
      hideBelow: "lg",
      cell: (row) => (
        <div className="min-w-0">
          <p className="truncate">{row.campus?.name_en}</p>
          <p className="truncate text-xs text-fg-muted">{row.shift?.name_en}</p>
        </div>
      ),
    },
    {
      key: "card",
      header: "Card",
      cell: (row) => (
        <div className="min-w-0">
          <Badge tone={row.card_valid ? "success" : "danger"} dot>
            {row.card_valid ? "Valid" : "Not valid"}
          </Badge>
          <p className="mt-0.5 truncate text-xs text-fg-muted">{row.term_status ? statusName(row.term_status) : "No semester"}</p>
        </div>
      ),
    },
    {
      key: "photo_uploaded_at",
      header: "Photo",
      sortable: true,
      cell: (row) => (
        <div className="flex flex-col items-start gap-1">
          <span className={row.photo_url ? "text-xs font-medium text-success" : "text-xs font-medium text-warning"}>{row.photo_url ? "Uploaded" : "Missing"}</span>
          {row.upload_pass_until && <UploadPassBadge until={row.upload_pass_until} />}
          {signInBlocked(row) && (
            <Badge tone="danger" dot className="shrink-0">
              Sign-in blocked
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "right",
      cell: (row) => (
        // Clicking a button must not also click the row (which opens the card preview).
        <div onClick={(e) => e.stopPropagation()}>
          <RowActions
            subject={row.name_en}
            inlineLimit={6}
            actions={[
              { id: "review", label: "Review card", icon: Eye, onSelect: () => setReviewing(row) },
              {
                id: "print",
                label: !row.card_valid ? "Print card (not valid)" : row.photo_url ? "Print card" : "Print card (needs a photo)",
                icon: Printer,
                onSelect: () => onPrint([row]),
                hidden: !canPrint,
                disabled: !isPrintable(row),
              },
              {
                // Special case: let only this student upload one photo (UploadPassSwitch on the card has the date).
                id: "upload-pass",
                label: row.upload_pass_until ? "Disable photo upload" : "Enable photo upload",
                icon: row.upload_pass_until ? Lock : Camera,
                onSelect: () => void uploadPass.run({ card: row, day: row.upload_pass_until ? null : defaultPassDay() }),
                hidden: !canGrantUpload,
                disabled: uploadPass.pending,
              },
              {
                // The student used up their portal sign-ins (3): let them sign in again.
                id: "reset-sign-ins",
                label: "Allow sign-in again",
                icon: Check,
                onSelect: () => void resetSignIns.run(row),
                hidden: !canGrantUpload || !signInBlocked(row),
                disabled: resetSignIns.pending,
              },
              { id: "edit", label: "Edit student", icon: Pencil, onSelect: () => router.push(`/students/${row.id}/edit`), hidden: !canEditStudent },
            ]}
          />
        </div>
      ),
    },
  ];

  return (
    <Card flush>
      <div className="flex flex-col gap-3 border-b border-border p-3 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput className="w-full sm:max-w-sm" placeholder="Search student ID or name…" defaultValue={search} onSearch={(v) => { setSearch(v); setPage(1); }} />
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            {active > 0 && (
              <Button variant="ghost" size="sm" leftIcon={X} onClick={() => { setFilters({}); setSearch(""); setDays({ from: "", to: "" }); setPage(1); }}>
                Clear filters
              </Button>
            )}
            {/* With rows ticked these act on the ticked students only; otherwise on everyone matching the filters. */}
            {canPrint && (
              <>
                <Dropdown
                  align="end"
                  trigger={(props) => (
                    <Button
                      variant="outline"
                      leftIcon={Download}
                      rightIcon={ChevronDown}
                      disabled={hasSelection ? false : total === 0}
                      loading={excel.pending || pdfBusy}
                      loadingText="Exporting…"
                      {...props}
                    >
                      {hasSelection ? `Export ${selected.size} selected` : "Export all"}
                    </Button>
                  )}
                  items={
                    hasSelection
                      ? [
                          {
                            id: "pdf",
                            label: "PDF (.pdf)",
                            icon: FileText,
                            description: `Student list and cards of the ${selectedPrintable} selected student${selectedPrintable === 1 ? "" : "s"} with a valid card and photo`,
                            disabled: selectedPrintable === 0,
                            onSelect: () => onPdf(selectedCards),
                          },
                          {
                            id: "excel",
                            label: "Excel (.xlsx)",
                            icon: FileSpreadsheet,
                            description: `The ${selected.size} selected student${selected.size === 1 ? "" : "s"}`,
                            onSelect: () => void excel.run([...selected.keys()]),
                          },
                        ]
                      : [
                          { id: "pdf", label: "PDF (.pdf)", icon: FileText, description: "For the print house: valid cards with a photo, student list first, 4 cards per page", onSelect: () => void loadAll.run("pdf") },
                          { id: "excel", label: "Excel (.xlsx)", icon: FileSpreadsheet, description: "List of every matching student, with card and photo status", onSelect: () => void excel.run(undefined) },
                        ]
                  }
                />
                {hasSelection ? (
                  <Button leftIcon={Printer} disabled={selectedPrintable === 0} onClick={() => onPrint(selectedCards)}>
                    Print {selectedPrintable} selected
                  </Button>
                ) : (
                  <Button leftIcon={Printer} disabled={total === 0} loading={loadAll.pending} loadingText="Preparing…" onClick={() => void loadAll.run("print")}>
                    Print all valid cards
                  </Button>
                )}
              </>
            )}
          </div>
        </div>

        {canPrint && selected.size > 0 && (
          <div className="flex flex-col gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm font-medium">
              {selected.size} student{selected.size === 1 ? "" : "s"} selected
              {selectedPrintable < selected.size && (
                <span className="ml-2 font-normal text-warning">
                  {selected.size - selectedPrintable} not valid or without a photo: not printed, but included in Excel
                </span>
              )}
            </p>
            <Button size="sm" variant="ghost" leftIcon={X} onClick={() => setSelected(new Map())}>
              Clear selection
            </Button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
          <ChoiceSelect label="Campus" emptyLabel="All campuses" value={filters.campus_id ?? ""} onChange={(v) => setFilter("campus_id", v)} options={toOptions(L?.campuses)} />
          <ChoiceSelect label="Faculty" emptyLabel="All faculties" value={filters.faculty_id ?? ""} onChange={(v) => setFilter("faculty_id", v)} options={toOptions(L?.faculties)} />
          <ChoiceSelect label="Major" emptyLabel="All majors" value={filters.major_id ?? ""} onChange={(v) => setFilter("major_id", v)} options={toOptions(majors)} />
          <ChoiceSelect label="Batch" emptyLabel="All batches" value={filters.batch_id ?? ""} onChange={(v) => setFilter("batch_id", v)} options={(L?.batches ?? []).map((b) => ({ value: String(b.id), label: b.code ?? b.name_en }))} />
          <ChoiceSelect label="Shift" emptyLabel="All shifts" value={filters.shift_id ?? ""} onChange={(v) => setFilter("shift_id", v)} options={toOptions(L?.shifts)} />
          <ChoiceSelect
            label="Year"
            emptyLabel="Any year"
            value={filters.year_level ?? ""}
            onChange={(v) => setFilter("year_level", v)}
            options={Array.from({ length: L?.max_year_level ?? 5 }, (_, i) => ({ value: String(i + 1), label: `Year ${i + 1}` }))}
          />
          <ChoiceSelect
            label="Semester"
            emptyLabel="Any semester"
            value={filters.semester ?? ""}
            onChange={(v) => setFilter("semester", v)}
            options={Array.from({ length: L?.semesters_per_year ?? 2 }, (_, i) => ({ value: String(i + 1), label: `Semester ${i + 1}` }))}
          />
          <ChoiceSelect
            label="Card"
            emptyLabel="Valid and not valid"
            value={filters.card_valid ?? ""}
            onChange={(v) => setFilter("card_valid", v)}
            options={[
              { value: "1", label: "Valid (studying this semester)" },
              { value: "0", label: "Not valid (dropped out, deferred…)" },
            ]}
          />
          <ChoiceSelect
            label="Photo"
            emptyLabel="Any"
            value={filters.has_photo ?? ""}
            onChange={(v) => setFilter("has_photo", v)}
            options={[
              { value: "1", label: "Uploaded" },
              { value: "0", label: "Missing" },
            ]}
          />
          {/* Photo submission date: e.g. print only the photos sent since the last print run. */}
          <Input label="Photo submitted from" type="date" value={days.from} max={days.to || undefined} onChange={(e) => setDay("from", e.target.value)} />
          <Input label="Photo submitted to" type="date" value={days.to} min={days.from || undefined} onChange={(e) => setDay("to", e.target.value)} />
        </div>
      </div>

      <DataTable
        caption="Students to print ID cards for"
        rowNumberOffset={data ? (data.meta.current_page - 1) * data.meta.per_page : 0}
        columns={columns}
        rows={data?.data}
        getRowId={(row) => row.id}
        loading={loading}
        error={error}
        onRetry={refetch}
        sort={sort}
        onSortChange={(next) => {
          setSort(next);
          setPage(1);
        }}
        onRowClick={(row) => setReviewing(row)}
        empty={<EmptyState compact icon={IdCardIcon} title="No matching students" description="Try other filters." />}
      />
      <div className="border-t border-border px-4 py-3">
        <Pagination page={page} pageCount={data?.meta.last_page ?? 1} total={data?.meta.total} pageSize={PAGE_SIZE} onPageChange={setPage} disabled={loading} />
      </div>

      <CardReviewModal
        card={reviewing}
        onClose={() => setReviewing(null)}
        canPrint={canPrint}
        canEdit={canEditStudent}
        pdfBusy={pdfBusy}
        onPrint={(card) => onPrint([card])}
        onPdf={(card) => onPdf([card])}
        onEdit={(card) => router.push(`/students/${card.id}/edit`)}
        statusName={statusName}
      />

    </Card>
  );
}
