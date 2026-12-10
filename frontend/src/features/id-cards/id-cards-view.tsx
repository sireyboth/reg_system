"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Camera,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  IdCard as IdCardIcon,
  ImageOff,
  Pencil,
  Printer,
  Search,
  Trash,
  X,
} from "@/components/icons";
import {
  Avatar,
  Button,
  Card,
  Checkbox,
  ConfirmationDialog,
  DataTable,
  Dropdown,
  EmptyState,
  Modal,
  PageContainer,
  PageHeader,
  Pagination,
  RowActions,
  SearchInput,
  Tabs,
  useToast,
  type DataTableColumn,
  type SortState,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { studentsApi } from "@/features/students/api";
import { ChoiceSelect, toOptions, useLookups } from "@/features/students/shared";
import { idCardsApi, MAX_PRINT_CARDS, publicUploadUrl, type IdCardData, type IdCardFilters } from "./api";
import { IdCard, PrintSheet } from "./id-card";
import { PdfExport } from "./pdf-export";

type Mode = "individual" | "setup";
const PAGE_SIZE = 20;
const FILTER_KEYS = ["campus_id", "faculty_id", "major_id", "batch_id", "shift_id", "year_level", "semester", "has_photo"] as const;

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
      toast.success("PDF downloaded", { description: `${count} card${count === 1 ? "" : "s"}` });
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
  const canEdit = can("id-cards.update");

  /**
   * A card is only printed (or put in a PDF) once the student has a photo. Leaves out the others
   * and says how many; returns null when none is left.
   */
  const onlyWithPhotos = (cards: IdCardData[]): IdCardData[] | null => {
    const ready = cards.filter((c) => c.photo_url);
    const missing = cards.length - ready.length;
    if (ready.length === 0) {
      toast.error("No cards to print", { description: "Cards are printed only for students with a photo. Upload a photo first." });
      return null;
    }
    if (missing > 0) {
      toast.warning(`${missing} student${missing === 1 ? "" : "s"} left out`, { description: "They have no photo yet, so their cards are not printed." });
    }
    return ready;
  };
  const print = (cards: IdCardData[]) => {
    const ready = onlyWithPhotos(cards);
    if (ready) setPrintCards(ready);
  };
  const exportPdf = (cards: IdCardData[]) => {
    const ready = onlyWithPhotos(cards);
    if (ready) setPdfCards(ready);
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(publicUploadUrl());
      toast.success("Link copied", { description: "Send it to students so they can upload their own photo." });
    } catch {
      toast.error("Could not copy", { description: publicUploadUrl() });
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="ID Cards"
        description="Preview and print student ID cards from the student list. Photos come from the public upload page or from staff."
        actions={
          <>
            <Button variant="outline" leftIcon={Copy} onClick={() => void copyLink()}>
              Copy photo upload link
            </Button>
            <Button variant="outline" leftIcon={ExternalLink} onClick={() => window.open("/id-photo", "_blank", "noopener")}>
              Open upload page
            </Button>
          </>
        }
      />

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
        <Individual initialSearch={params.get("search") ?? ""} canPrint={canPrint} canEdit={canEdit} onPrint={print} onPdf={exportPdf} pdfBusy={!!pdfCards} />
      ) : (
        <BySetup
          canPrint={canPrint}
          canEdit={canEdit}
          canEditStudent={can("students.update")}
          canDelete={can("students.delete")}
          onPrint={print}
          onPdf={exportPdf}
          pdfBusy={!!pdfCards}
        />
      )}

      {printCards && <PrintSheet cards={printCards} onDone={donePrinting} />}
      {pdfCards && (
        <PdfExport cards={pdfCards} fileName={`id-cards-${new Date().toISOString().slice(0, 10)}.pdf`} onDone={pdfDone} onError={pdfFailed} />
      )}
    </PageContainer>
  );
}

// ---- Individually: search by student ID --------------------------------------------------------

function Individual({
  initialSearch,
  canPrint,
  canEdit,
  onPrint,
  onPdf,
  pdfBusy,
}: {
  initialSearch: string;
  canPrint: boolean;
  canEdit: boolean;
  onPrint: (cards: IdCardData[]) => void;
  onPdf: (cards: IdCardData[]) => void;
  pdfBusy: boolean;
}) {
  const toast = useToast();
  const [search, setSearch] = useState(initialSearch);
  const query = { search, per_page: 10 };
  const { data, loading, error, refetch } = useRequest((signal) => idCardsApi.list(query, signal), query, { enabled: search.length > 0 });

  const fileInput = useRef<HTMLInputElement>(null);
  const [uploadFor, setUploadFor] = useState<IdCardData | null>(null);

  const upload = useAsyncAction((vars: { card: IdCardData; file: File }) => idCardsApi.uploadPhoto(vars.card.id, vars.file), {
    onSuccess: (card) => {
      toast.success("Photo saved", { description: `${card.student_code} · ${card.name_en}` });
      refetch();
    },
    onError: (err) => toast.error("Upload failed", { description: getErrorMessage(err) }),
  });
  const remove = useAsyncAction((card: IdCardData) => idCardsApi.deletePhoto(card.id), {
    onSuccess: () => {
      toast.success("Photo removed");
      refetch();
    },
    onError: (err) => toast.error("Could not remove photo", { description: getErrorMessage(err) }),
  });

  const cards = search ? (data?.data ?? []) : [];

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

      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && uploadFor) void upload.run({ card: uploadFor, file });
          e.target.value = "";
        }}
      />

      {!search ? (
        <EmptyState icon={Search} title="Search for a student" description="Enter a student ID above to preview and print their ID card." />
      ) : error ? (
        <EmptyState icon={X} title="Could not load students" description={getErrorMessage(error)} action={<Button onClick={refetch}>Try again</Button>} />
      ) : !loading && cards.length === 0 ? (
        <EmptyState icon={Search} title="No student found" description={`Nothing matches “${search}”.`} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {cards.map((card) => (
            <Card key={card.id} className="flex flex-col items-center gap-4">
              <div className="max-w-full overflow-x-auto">
                <IdCard card={card} scale={1.15} />
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {canPrint && (
                  <>
                    <Button leftIcon={Printer} disabled={!card.photo_url} onClick={() => onPrint([card])}>
                      Print card
                    </Button>
                    <Button variant="outline" leftIcon={FileText} disabled={!card.photo_url} loading={pdfBusy} loadingText="Making PDF…" onClick={() => onPdf([card])}>
                      PDF
                    </Button>
                  </>
                )}
                {canEdit && (
                  <Button
                    variant="outline"
                    leftIcon={Camera}
                    loading={upload.pending && uploadFor?.id === card.id}
                    onClick={() => {
                      setUploadFor(card);
                      fileInput.current?.click();
                    }}
                  >
                    {card.photo_url ? "Replace photo" : "Upload photo"}
                  </Button>
                )}
                {canEdit && card.photo_url && (
                  <Button variant="danger-soft" leftIcon={Trash} loading={remove.pending} onClick={() => void remove.run(card)}>
                    Remove photo
                  </Button>
                )}
              </div>
              {!card.photo_url && <p className="text-xs text-warning">No photo yet: upload one before this card can be printed.</p>}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- By academic setup: faculty / major / batch / shift / year / semester --------------------------

function BySetup({
  canPrint,
  canEdit,
  canEditStudent,
  canDelete,
  onPrint,
  onPdf,
  pdfBusy,
}: {
  canPrint: boolean;
  /** Upload, replace or remove ID card photos. */
  canEdit: boolean;
  canEditStudent: boolean;
  canDelete: boolean;
  onPrint: (cards: IdCardData[]) => void;
  onPdf: (cards: IdCardData[]) => void;
  pdfBusy: boolean;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const lookups = useLookups();
  const L = lookups.data;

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

  const query = { ...filters, search: search || undefined, page, per_page: PAGE_SIZE, sort: sort?.key, direction: sort?.direction };
  const { data, loading, error, refetch } = useRequest((signal) => idCardsApi.list(query, signal), query);

  // Row actions: review the card, change the photo, delete the student.
  const [reviewing, setReviewing] = useState<IdCardData | null>(null);
  const [deleting, setDeleting] = useState<IdCardData | null>(null);
  const [removingPhoto, setRemovingPhoto] = useState<IdCardData | null>(null);
  const [uploadFor, setUploadFor] = useState<IdCardData | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const pickPhoto = (card: IdCardData) => {
    setUploadFor(card);
    fileInput.current?.click();
  };

  const upload = useAsyncAction((vars: { card: IdCardData; file: File }) => idCardsApi.uploadPhoto(vars.card.id, vars.file), {
    onSuccess: (card) => {
      toast.success("Photo saved", { description: `${card.student_code} · ${card.name_en}` });
      // Keep the open preview in step with the new photo.
      setReviewing((r) => (r?.id === card.id ? card : r));
      refetch();
    },
    onError: (err) => toast.error("Upload failed", { description: getErrorMessage(err) }),
  });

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
  const selectedWithPhoto = selectedCards.filter((c) => c.photo_url).length;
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
  const active = Object.values(filters).filter(Boolean).length + (search ? 1 : 0);

  // Everything that matches the filters, for "print all" / "PDF of all": only students with a photo.
  const loadAll = useAsyncAction(
    async (target: "print" | "pdf") => {
      if (filters.has_photo === "0") throw new Error("The Photo filter is set to Missing: those students have no photo to print.");
      const all = await idCardsApi.list({ ...query, has_photo: "1", page: 1, per_page: MAX_PRINT_CARDS });
      if (all.meta.total > MAX_PRINT_CARDS) {
        throw new Error(`${all.meta.total} students with photos match. Narrow the filters to ${MAX_PRINT_CARDS} or fewer.`);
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
      idCardsApi.exportExcel(ids ? { ids } : { ...filters, search: search || undefined, sort: sort?.key, direction: sort?.direction }),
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
      key: "photo_uploaded_at",
      header: "Photo",
      sortable: true,
      cell: (row) => (
        <span className={row.photo_url ? "text-xs font-medium text-success" : "text-xs font-medium text-warning"}>{row.photo_url ? "Uploaded" : "Missing"}</span>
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
                label: row.photo_url ? "Print card" : "Print card (needs a photo)",
                icon: Printer,
                onSelect: () => onPrint([row]),
                hidden: !canPrint,
                disabled: !row.photo_url,
              },
              { id: "edit", label: "Edit student", icon: Pencil, onSelect: () => router.push(`/students/${row.id}/edit`), hidden: !canEditStudent },
              { id: "photo", label: row.photo_url ? "Replace photo" : "Upload photo", icon: Camera, onSelect: () => pickPhoto(row), hidden: !canEdit },
              { id: "remove-photo", label: "Remove photo", icon: ImageOff, onSelect: () => setRemovingPhoto(row), hidden: !canEdit || !row.photo_url, danger: true },
              { id: "delete", label: "Delete student", icon: Trash, onSelect: () => setDeleting(row), hidden: !canDelete, danger: true },
            ]}
          />
        </div>
      ),
    },
  ];

  return (
    <Card flush>
      <div className="flex flex-col gap-3 border-b border-border p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SearchInput className="sm:max-w-sm" placeholder="Search student ID or name…" defaultValue={search} onSearch={(v) => { setSearch(v); setPage(1); }} />
          <div className="flex items-center gap-3">
            {active > 0 && (
              <Button variant="ghost" size="sm" leftIcon={X} onClick={() => { setFilters({}); setSearch(""); setPage(1); }}>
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
                            description: `Cards of the ${selectedWithPhoto} selected student${selectedWithPhoto === 1 ? "" : "s"} with a photo`,
                            disabled: selectedWithPhoto === 0,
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
                          { id: "pdf", label: "PDF (.pdf)", icon: FileText, description: "Cards of every matching student with a photo, 9 per A4 page", onSelect: () => void loadAll.run("pdf") },
                          { id: "excel", label: "Excel (.xlsx)", icon: FileSpreadsheet, description: "List of every matching student, with photo status", onSelect: () => void excel.run(undefined) },
                        ]
                  }
                />
                {hasSelection ? (
                  <Button leftIcon={Printer} disabled={selectedWithPhoto === 0} onClick={() => onPrint(selectedCards)}>
                    Print {selectedWithPhoto} selected
                  </Button>
                ) : (
                  <Button leftIcon={Printer} disabled={total === 0} loading={loadAll.pending} loadingText="Preparing…" onClick={() => void loadAll.run("print")}>
                    Print all with photos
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
              {selectedWithPhoto < selected.size && (
                <span className="ml-2 font-normal text-warning">
                  {selected.size - selectedWithPhoto} without a photo: not printed, but included in Excel
                </span>
              )}
            </p>
            <Button size="sm" variant="ghost" leftIcon={X} onClick={() => setSelected(new Map())}>
              Clear selection
            </Button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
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
            label="Photo"
            emptyLabel="Any"
            value={filters.has_photo ?? ""}
            onChange={(v) => setFilter("has_photo", v)}
            options={[
              { value: "1", label: "Uploaded" },
              { value: "0", label: "Missing" },
            ]}
          />
        </div>
      </div>

      <DataTable
        caption="Students to print ID cards for"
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

      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && uploadFor) void upload.run({ card: uploadFor, file });
          e.target.value = "";
        }}
      />

      <Modal
        open={!!reviewing}
        onClose={() => setReviewing(null)}
        title="Review ID card"
        description={reviewing ? `${reviewing.student_code} · ${reviewing.name_en}` : undefined}
        size="md"
        footer={
          reviewing && (
            <div className="flex w-full flex-wrap justify-end gap-2">
              {canEditStudent && (
                <Button variant="outline" leftIcon={Pencil} onClick={() => router.push(`/students/${reviewing.id}/edit`)}>
                  Edit student
                </Button>
              )}
              {canEdit && (
                <Button variant="outline" leftIcon={Camera} loading={upload.pending} onClick={() => pickPhoto(reviewing)}>
                  {reviewing.photo_url ? "Replace photo" : "Upload photo"}
                </Button>
              )}
              {canPrint && (
                <>
                  <Button variant="outline" leftIcon={FileText} disabled={!reviewing.photo_url} loading={pdfBusy} loadingText="Making PDF…" onClick={() => onPdf([reviewing])}>
                    PDF
                  </Button>
                  <Button leftIcon={Printer} disabled={!reviewing.photo_url} onClick={() => onPrint([reviewing])}>
                    Print card
                  </Button>
                </>
              )}
            </div>
          )
        }
      >
        {reviewing && (
          <div className="flex flex-col items-center gap-3">
            <div className="max-w-full overflow-x-auto">
              <IdCard card={reviewing} scale={1.15} />
            </div>
            {!reviewing.photo_url && <p className="text-xs text-warning">No photo yet: upload one before this card can be printed.</p>}
          </div>
        )}
      </Modal>

      <ConfirmationDialog
        open={!!removingPhoto}
        onClose={() => setRemovingPhoto(null)}
        tone="danger"
        title="Remove this photo?"
        description={removingPhoto ? `${removingPhoto.student_code} · ${removingPhoto.name_en} will have no photo on their card until a new one is uploaded.` : undefined}
        confirmLabel="Remove photo"
        pendingLabel="Removing…"
        onConfirm={async () => {
          if (!removingPhoto) return;
          await idCardsApi.deletePhoto(removingPhoto.id);
          toggle(removingPhoto, false);
          toast.success("Photo removed", { description: `${removingPhoto.student_code} · ${removingPhoto.name_en}` });
          refetch();
        }}
      />

      <ConfirmationDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        tone="danger"
        title="Delete this student?"
        description={
          deleting
            ? `${deleting.student_code} · ${deleting.name_en} will be removed from the student list and ID cards. You can restore them from Students → Deleted.`
            : undefined
        }
        confirmLabel="Delete student"
        pendingLabel="Deleting…"
        onConfirm={async () => {
          if (!deleting) return;
          await studentsApi.remove(deleting.id);
          toggle(deleting, false);
          toast.success("Student deleted", { description: `${deleting.student_code} · ${deleting.name_en}` });
          refetch();
        }}
      />
    </Card>
  );
}
