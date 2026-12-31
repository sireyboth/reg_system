"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Camera, Check, ChevronDown, ChevronUp, Download, Eye, FileSpreadsheet, FileText, IdCard as IdCardIcon, List, Lock, Pencil, Printer, RotateCcw, X, type IconComponent } from "@/components/icons";
import {
  Avatar,
  Badge,
  Button,
  Checkbox,
  ConfirmationDialog,
  Input,
  DataTable,
  Dropdown,
  EmptyState,
  PageContainer,
  PageHeader,
  Pagination,
  RowActions,
  SearchInput,
  useToast,
  type DataTableColumn,
  type SortState,
} from "@/components/ui";
import { SharePublicLink } from "@/components/public";
import { SegmentedTabs, useExamAccent } from "@/features/exams/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { dayStart } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { ChoiceSelect, optionName, toOptions, useLookups } from "@/features/students/shared";
import { cn } from "@/lib/cn";
import { idCardsApi, MAX_PRINT_CARDS, PUBLIC_PHOTO_PATH, type IdCardData, type IdCardFilters } from "./api";
import { CardManageModal } from "./card-manage-modal";
import { canOutput, isDone, OutputBadges, useAllowAgain } from "./card-output";
import { CardStats } from "./card-stats";
import { CARD_GRID, CardTile, CardTileSkeleton } from "./card-tile";
import { ProgramLabel, PROGRAMS } from "./card-program";
import { PrintSheet } from "./id-card";
import { findBadPhotos } from "./bad-photos";
import { PdfExport } from "./pdf-export";
import { StudentUploadSwitch } from "./upload-settings";
import { defaultPassDay, signInBlocked, UploadPassBadge, useResetManySignIns, useResetSignIns, useUploadPass } from "./upload-pass";

/** How the list is shown: ID cards (default), or a table for ticking many students. */
type View = "cards" | "table";
/** Fills complete rows of 2, 3 or 4 cards. */
const PAGE_SIZE = 24;

const FILTER_KEYS = ["campus_id", "faculty_id", "major_id", "batch_id", "shift_id", "year_level", "semester", "has_photo", "card_valid", "output", "card_downloaded", "sign_in_blocked", "program"] as const;

/** Sort choices above the cards; the table sorts by its column headers. */
const SORTS = [
  { value: "default", label: "Student ID" },
  { value: "name_en:asc", label: "Name (A–Z)" },
  { value: "photo_uploaded_at:desc", label: "Newest photo" },
];

export function IdCardsView() {
  useExamAccent();
  const toast = useToast();
  const { can } = useAuth();
  const [printCards, setPrintCards] = useState<IdCardData[] | null>(null);
  // Printed cards waiting for "Did the cards print?": the browser does not tell whether Print or Cancel was pressed.
  const [askPrinted, setAskPrinted] = useState<IdCardData[] | null>(null);
  const donePrinting = useCallback(() => {
    setAskPrinted(printCards);
    setPrintCards(null);
  }, [printCards]);
  const printFailed = useCallback(
    (err: unknown) => {
      setPrintCards(null);
      toast.error("Could not print the cards", { description: getErrorMessage(err) });
    },
    [toast],
  );
  // Goes up when cards were marked, to reload the list and clear the ticks.
  const [marked, setMarked] = useState(0);
  const [pdfCards, setPdfCards] = useState<IdCardData[] | null>(null);
  const pdfDone = useCallback(
    (count: number) => {
      const ids = (pdfCards ?? []).map((c) => c.id);
      setPdfCards(null);
      toast.success("Printing PDF downloaded", { description: `Student list and ${count} card${count === 1 ? "" : "s"} for the print house, 4 per page` });
      idCardsApi
        .markOutput("exported", ids)
        .then(() => setMarked((n) => n + 1))
        .catch((err) => toast.error("The PDF was made, but the cards could not be marked as exported", { description: getErrorMessage(err) }));
    },
    [toast, pdfCards],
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
   * not dropped out, deferred...), the student has a photo, and it was not printed or exported before. Leaves out the others and says how
   * many; returns null when none is left.
   */
  const onlyPrintable = (cards: IdCardData[]): IdCardData[] | null => {
    const ready = cards.filter(canOutput);
    const done = cards.filter((c) => c.card_valid && c.photo_url && isDone(c)).length;
    const invalid = cards.filter((c) => !c.card_valid).length;
    const noPhoto = cards.filter((c) => c.card_valid && !c.photo_url).length;
    if (ready.length === 0) {
      toast.error("No cards to print", {
        description: done > 0
          ? "Already printed or exported. Open the card and choose “Allow print and export again” to make it again."
          : invalid > 0 && noPhoto === 0
          ? "These cards are not valid: the students dropped out, deferred or are not studying this semester."
          : "Cards are printed only for students who are studying this semester and have a photo.",
      });
      return null;
    }
    const left = [
      done > 0 ? `${done} already printed or exported` : null,
      invalid > 0 ? `${invalid} not valid (dropped out, deferred…)` : null,
      noPhoto > 0 ? `${noPhoto} without a photo` : null,
    ].filter(Boolean);
    if (left.length > 0) {
      const count = done + invalid + noPhoto;
      toast.warning(`${count} student${count === 1 ? "" : "s"} left out`, { description: `${left.join(", ")}: their cards are not printed.` });
    }
    return ready;
  };
  // Read the cards again first: someone else may have printed them since the list was loaded.
  const output = useAsyncAction(
    async (target: "print" | "pdf", cards: IdCardData[]) => {
      if (cards.length > MAX_PRINT_CARDS) throw new Error(`Choose ${MAX_PRINT_CARDS} cards or fewer.`);
      const fresh = await idCardsApi.byIds(cards.map((c) => c.id));
      return { target, cards: fresh, bad: await findBadPhotos(fresh.filter(canOutput)) };
    },
    {
      onSuccess: ({ target, cards, bad }) => {
        if (bad.length > 0) {
          const names = bad.slice(0, 5).map((b) => `${b.card.name_en}: ${b.problem}`);
          if (bad.length > names.length) names.push(`and ${bad.length - names.length} more.`);
          toast.error(`${bad.length} card${bad.length === 1 ? "" : "s"} left out: bad photo`, { description: names.join(" ") });
          const ids = new Set(bad.map((b) => b.card.id));
          cards = cards.filter((c) => !ids.has(c.id));
          if (cards.length === 0) return;
        }
        const ready = onlyPrintable(cards);
        if (ready) (target === "print" ? setPrintCards : setPdfCards)(ready);
      },
      onError: (err) => toast.error("Could not prepare cards", { description: getErrorMessage(err) }),
    },
  );
  const print = (cards: IdCardData[]) => void output.run("print", cards);
  const exportPdf = (cards: IdCardData[]) => void output.run("pdf", cards);

  return (
    <PageContainer width="full" className="relative isolate min-h-[calc(100dvh-var(--topbar-height))]">
      <div className="idc-backdrop" aria-hidden="true">
        <div />
      </div>
      <div className="mx-auto w-full max-w-[1600px]">
        <PageHeader
          title="ID Cards"
          description="Click a card to upload its photo, enable the student's own upload, edit or print it."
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

        <CardBrowser
          canPrint={canPrint}
          canEditStudent={can("students.update")}
          canGrantUpload={can("id-cards.update")}
          onPrint={print}
          onPdf={exportPdf}
          pdfBusy={!!pdfCards || output.pending}
          marked={marked}
        />
      </div>

      <ConfirmationDialog
        open={!!askPrinted}
        onClose={() => setAskPrinted(null)}
        onConfirm={async () => {
          await idCardsApi.markOutput("printed", (askPrinted ?? []).map((c) => c.id));
          setMarked((n) => n + 1);
        }}
        title={askPrinted?.length === 1 ? "Did the card print?" : `Did the ${askPrinted?.length ?? 0} cards print?`}
        description="Printed cards are marked and locked, so they are not printed twice. You can allow them again at any time."
        confirmLabel="Yes, mark as printed"
        pendingLabel="Saving…"
        cancelLabel="No, not printed"
      />
      {printCards && <PrintSheet cards={printCards} onDone={donePrinting} onError={printFailed} />}
      {pdfCards && (
        <PdfExport cards={pdfCards} onDone={pdfDone} onError={pdfFailed} />
      )}
    </PageContainer>
  );
}

/**
 * Cards print IDs with leading zeros ("0013554") but many records are stored without ("13554"). The
 * search matches part of an ID, so dropping the zeros finds both; stored IDs are never changed.
 */
const searchText = (text: string) => (/^0+[1-9]\d*$/.test(text) ? text.replace(/^0+/, "") : text);

// ---- The student list: search, filters, and the cards or the table --------------------------------

function CardBrowser({
  canPrint,
  canEditStudent,
  canGrantUpload,
  onPrint,
  onPdf,
  pdfBusy,
  marked,
}: {
  canPrint: boolean;
  /** Edit the student (on the student form). */
  canEditStudent: boolean;
  /** Upload photos, enable a student's own upload, allow sign-in again (id-cards.update). */
  canGrantUpload: boolean;
  onPrint: (cards: IdCardData[]) => void;
  onPdf: (cards: IdCardData[]) => void;
  pdfBusy: boolean;
  /** Goes up when cards were marked as printed or exported. */
  marked: number;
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
      // A program the page does not know would be refused by the API, so it is left out.
      if (key === "program") initial.program = PROGRAMS.find((p) => p.id === v)?.id;
      else if (v) initial[key] = v;
    }
    return initial;
  });
  const [search, setSearch] = useState(params.get("search") ?? "");
  const [view, setView] = useState<View>("cards");
  const [searchKey, setSearchKey] = useState(0);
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
  const allFilters: IdCardFilters = { ...filters, ...submitted, search: searchText(search) || undefined };

  const query = { ...allFilters, page, per_page: PAGE_SIZE, sort: sort?.key, direction: sort?.direction };
  const { data, loading, error, refetch } = useRequest((signal) => idCardsApi.list(query, signal), [query, marked]);

  // The open card (CardManageModal). Removing photos and deleting students are deliberately not offered here.
  const [opened, setOpened] = useState<IdCardData | null>(null);
  // Goes up after every change, to reload the totals.
  const [version, setVersion] = useState(0);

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
  /** After a change to one card: show it in the open dialog and the selection, and reload the list and totals. */
  const changed = (card: IdCardData) => {
    setOpened((o) => (o?.id === card.id ? card : o));
    setSelected((prev) => (prev.has(card.id) ? new Map(prev).set(card.id, card) : prev));
    setVersion((n) => n + 1);
    refetch();
  };
  const uploadPass = useUploadPass(changed);
  const resetSignIns = useResetSignIns(changed);
  const edit = (card: IdCardData) => {
    setOpened(null);
    router.push(`/students/${card.id}/edit`);
  };
  const [lastMarked, setLastMarked] = useState(marked);
  if (lastMarked !== marked) {
    setLastMarked(marked);
    setSelected(new Map()); // those cards are done
  }
  const allowed = () => {
    setOpened((o) => o && { ...o, printed_at: null, exported_at: null });
    setSelected(new Map());
    setVersion((n) => n + 1);
    refetch();
  };
  const allowAgain = useAllowAgain(allowed);
  const resetManySignIns = useResetManySignIns(() => {
    setSelected(new Map());
    setPage(1); // with the Blocked filter on, they leave the list
    setVersion((n) => n + 1);
    refetch();
  });
  /** Print or export from the open card: close it first, as the print window takes over the screen. */
  const fromCard = (action: (cards: IdCardData[]) => void) => (card: IdCardData) => {
    setOpened(null);
    action([card]);
  };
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
  // Only valid cards with a photo, not made before, are printed; Excel lists everyone ticked.
  const selectedPrintable = selectedCards.filter(canOutput).length;
  const selectedDone = selectedCards.filter(isDone).map((c) => c.id);
  const selectedBlocked = selectedCards.filter(signInBlocked).map((c) => c.id);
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
  // Filters inside the fold-out panel; opened from the start when the student list passed some.
  // The program is not counted: its tabs above the totals show it.
  const panelCount = Object.entries(filters).filter(([key, value]) => key !== "program" && value).length + (days.from ? 1 : 0) + (days.to ? 1 : 0);
  const [showFilters, setShowFilters] = useState(panelCount > 0);
  const active = panelCount + (search ? 1 : 0) + (filters.program ? 1 : 0);

  // Everything that matches the filters, for "print all" / "PDF of all": only students with a photo.
  const loadAll = useAsyncAction(
    async (target: "print" | "pdf") => {
      if (filters.has_photo === "0") throw new Error("The Photo filter is set to Missing: those students have no photo to print.");
      if (filters.card_valid === "0") throw new Error("The Card filter is set to Not valid: those cards are not printed.");
      if (filters.output && filters.output !== "none") throw new Error("The Print status filter shows cards that are already done. Tick them and choose Allow again first.");
      // Only valid cards with a photo that were not made before: dropped-out or deferred students are never printed.
      const all = await idCardsApi.list({ ...query, has_photo: "1", card_valid: "1", output: "none", page: 1, per_page: MAX_PRINT_CARDS });
      if (all.meta.total === 0) throw new Error("No card is ready: every match is printed, exported, not valid or without a photo.");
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
      cell: (row) => <span className="text-xs font-semibold tabular-nums">{row.student_code}</span>,
    },
    {
      key: "name_en",
      header: "Student", cardTitle: true,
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
      key: "program",
      header: "Program",
      hideBelow: "md",
      cell: (row) => <ProgramLabel program={row.design} />,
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
          {isDone(row) && (
            <div className="mt-1 flex flex-wrap gap-1">
              <OutputBadges card={row} />
            </div>
          )}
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
            inlineLimit={7}
            actions={[
              { id: "review", label: "Open card", icon: Eye, onSelect: () => setOpened(row) },
              {
                id: "print",
                label: !row.card_valid ? "Print card (not valid)" : !row.photo_url ? "Print card (needs a photo)" : isDone(row) ? "Print card (already done)" : "Print card",
                icon: Printer,
                onSelect: () => onPrint([row]),
                hidden: !canPrint,
                disabled: !canOutput(row),
              },
              {
                id: "allow-again",
                label: "Allow print and export again",
                icon: RotateCcw,
                onSelect: () => void allowAgain.run([row.id]),
                hidden: !canGrantUpload || !isDone(row),
                disabled: allowAgain.pending,
              },
              {
                // Special case: let only this student upload one photo (the open card has the date).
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
              { id: "edit", label: "Edit student", icon: Pencil, onSelect: () => edit(row), hidden: !canEditStudent },
            ]}
          />
        </div>
      ),
    },
  ];

  return (
    <>
      <CardStats filters={filters} onFilter={setFilter} version={version + marked} />

      <section aria-label="Find students" className="idc-glass mb-4 flex flex-col gap-3 p-3 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex w-full items-center gap-2 lg:max-w-xl">
            {/* Keyed so Clear filters also empties the box, which keeps its own text. */}
            <SearchInput key={searchKey} placeholder="Search student ID or name…" defaultValue={search} loading={loading && !!search} onSearch={(v) => { setSearch(v); setPage(1); }} />
            <Button variant="outline" rightIcon={showFilters ? ChevronUp : ChevronDown} aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)} className="shrink-0">
              Filters{panelCount > 0 ? ` (${panelCount})` : ""}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            {active > 0 && (
              <Button variant="ghost" size="sm" leftIcon={X} onClick={() => { setFilters({}); setSearch(""); setDays({ from: "", to: "" }); setPage(1); setSearchKey((k) => k + 1); }}>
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
                            description: `Student list and cards of the ${selectedPrintable} selected student${selectedPrintable === 1 ? "" : "s"} whose card is ready`,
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
                          { id: "pdf", label: "PDF (.pdf)", icon: FileText, description: "For the print house: valid cards with a photo, not made before. Student list first, 4 cards per page", onSelect: () => void loadAll.run("pdf") },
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
                    Print all ready cards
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
                  {selected.size - selectedPrintable} not ready (already done, not valid or no photo): not printed, but included in Excel
                </span>
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              {canGrantUpload && selectedDone.length > 0 && (
                <Button
                  size="sm"
                  leftIcon={RotateCcw}
                  loading={allowAgain.pending}
                  disabled={selectedDone.length > MAX_PRINT_CARDS}
                  onClick={() => void allowAgain.run(selectedDone)}
                  className="bg-success text-white hover:bg-success/90"
                >
                  Allow {selectedDone.length} again
                </Button>
              )}
              {canGrantUpload && selectedBlocked.length > 0 && (
                <Button
                  size="sm"
                  leftIcon={Check}
                  loading={resetManySignIns.pending}
                  disabled={selectedBlocked.length > MAX_PRINT_CARDS}
                  onClick={() => void resetManySignIns.run(selectedBlocked)}
                  className="bg-success text-white hover:bg-success/90"
                >
                  Allow {selectedBlocked.length} to sign in again
                </Button>
              )}
              <Button size="sm" variant="ghost" leftIcon={X} onClick={() => setSelected(new Map())}>
                Clear selection
              </Button>
            </div>
          </div>
        )}

        {showFilters && (
          <div className="grid grid-cols-2 gap-3 border-t border-border/70 pt-3 md:grid-cols-3 lg:grid-cols-5">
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
            <ChoiceSelect
              label="Print status"
              emptyLabel="Any"
              value={filters.output ?? ""}
              onChange={(v) => setFilter("output", v)}
              options={[
                { value: "none", label: "Not printed or exported yet" },
                { value: "printed", label: "Printed" },
                { value: "exported", label: "Exported" },
              ]}
            />
            <ChoiceSelect
              label="Card download"
              emptyLabel="Any"
              value={filters.card_downloaded ?? ""}
              onChange={(v) => setFilter("card_downloaded", v)}
              options={[
                { value: "1", label: "Downloaded" },
                { value: "0", label: "Not downloaded" },
              ]}
            />
            <ChoiceSelect
              label="Portal sign-in"
              emptyLabel="Any"
              value={filters.sign_in_blocked ?? ""}
              onChange={(v) => setFilter("sign_in_blocked", v)}
              options={[
                { value: "1", label: "Blocked" },
                { value: "0", label: "Not blocked" },
              ]}
            />
            {/* Photo submission date: e.g. print only the photos sent since the last print run. */}
            <Input label="Photo submitted from" type="date" value={days.from} max={days.to || undefined} onChange={(e) => setDay("from", e.target.value)} />
            <Input label="Photo submitted to" type="date" value={days.to} min={days.from || undefined} onChange={(e) => setDay("to", e.target.value)} />
          </div>
        )}
      </section>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-h-9 items-center gap-4 text-sm">
          {view === "cards" && canPrint && (
            <Checkbox
              label="Select page"
              checked={tickable.length > 0 && tickedOnPage === tickable.length}
              indeterminate={tickedOnPage > 0 && tickedOnPage < tickable.length}
              disabled={tickable.length === 0}
              onCheckedChange={togglePage}
            />
          )}
          <p className="text-fg-muted" aria-live="polite">
            {data ? `${total.toLocaleString()} student${total === 1 ? "" : "s"}` : "Loading students…"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {view === "cards" && (
            <ChoiceSelect
              aria-label="Sort cards by"
              required
              value={sort ? `${sort.key}:${sort.direction}` : "default"}
              onChange={(v) => {
                const [key, direction] = v.split(":");
                setSort(v === "default" ? null : { key, direction: direction === "desc" ? "desc" : "asc" });
                setPage(1);
              }}
              options={SORTS}
            />
          )}
          <SegmentedTabs<View>
            value={view}
            onChange={(next) => {
              // The table can sort in ways the card view has no choice for, so each starts by student ID.
              setView(next);
              setSort(null);
            }}
            items={[
              { id: "cards", label: <ViewLabel icon={IdCardIcon} text="Cards" /> },
              { id: "table", label: <ViewLabel icon={List} text="Table" /> },
            ]}
          />
        </div>
      </div>

      {view === "cards" ? (
        error ? (
          <div className="idc-glass">
            <EmptyState icon={X} title="Could not load students" description={getErrorMessage(error)} action={<Button onClick={refetch}>Try again</Button>} />
          </div>
        ) : !data ? (
          <div className={CARD_GRID}>
            {Array.from({ length: 6 }, (_, i) => (
              <CardTileSkeleton key={i} />
            ))}
          </div>
        ) : data.data.length === 0 ? (
          <div className="idc-glass">
            <EmptyState icon={IdCardIcon} title="No matching students" description="Try another ID or name, or clear the filters." />
          </div>
        ) : (
          <div className={cn(CARD_GRID, "transition-opacity", loading && "opacity-60")} aria-busy={loading}>
            {data.data.map((card) => (
              <CardTile
                key={card.id}
                card={card}
                statusName={card.term_status ? statusName(card.term_status) : undefined}
                selected={selected.has(card.id)}
                onSelect={canPrint ? (on) => toggle(card, on) : undefined}
                canGrantUpload={canGrantUpload}
                canEditStudent={canEditStudent}
                canPrint={canPrint}
                onOpen={() => setOpened(card)}
                onEdit={() => edit(card)}
                onPrint={() => onPrint([card])}
                onChanged={changed}
                onAllowed={allowed}
              />
            ))}
          </div>
        )
      ) : (
        <div className="idc-glass overflow-hidden">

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
          onRowClick={(row) => setOpened(row)}
          empty={<EmptyState compact icon={IdCardIcon} title="No matching students" description="Try other filters." />}
        />
        </div>
      )}

      <div className="idc-glass mt-4 px-4 py-3">
        <Pagination page={page} pageCount={data?.meta.last_page ?? 1} total={data?.meta.total} pageSize={PAGE_SIZE} onPageChange={setPage} disabled={loading} />
      </div>

      <CardManageModal
        card={opened}
        onClose={() => setOpened(null)}
        canManage={canGrantUpload}
        canEditStudent={canEditStudent}
        canPrint={canPrint}
        pdfBusy={pdfBusy}
        onPrint={fromCard(onPrint)}
        onPdf={fromCard(onPdf)}
        onEdit={edit}
        onChanged={changed}
        onAllowed={allowed}
        statusName={statusName}
      />
    </>
  );
}

function ViewLabel({ icon: Icon, text }: { icon: IconComponent; text: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon size={15} aria-hidden="true" />
      {text}
    </span>
  );
}
