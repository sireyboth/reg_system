"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Camera, Copy, ExternalLink, IdCard as IdCardIcon, Printer, Search, Trash, X } from "@/components/icons";
import {
  Avatar,
  Button,
  Card,
  DataTable,
  EmptyState,
  PageContainer,
  PageHeader,
  Pagination,
  SearchInput,
  Tabs,
  useToast,
  type DataTableColumn,
} from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { ChoiceSelect, toOptions, useLookups } from "@/features/students/shared";
import { idCardsApi, MAX_PRINT_CARDS, publicUploadUrl, type IdCardData, type IdCardFilters } from "./api";
import { IdCard, PrintSheet } from "./id-card";

type Mode = "individual" | "setup";
const PAGE_SIZE = 20;
const FILTER_KEYS = ["faculty_id", "major_id", "batch_id", "shift_id", "year_level", "semester", "has_photo"] as const;

export function IdCardsView() {
  const params = useSearchParams();
  const toast = useToast();
  const { can } = useAuth();
  const [mode, setMode] = useState<Mode>(params.get("tab") === "setup" ? "setup" : "individual");
  const [printCards, setPrintCards] = useState<IdCardData[] | null>(null);
  const donePrinting = useCallback(() => setPrintCards(null), []);

  const canPrint = can("id-cards.export");
  const canEdit = can("id-cards.update");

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
        <Individual initialSearch={params.get("search") ?? ""} canPrint={canPrint} canEdit={canEdit} onPrint={(cards) => setPrintCards(cards)} />
      ) : (
        <BySetup canPrint={canPrint} onPrint={(cards) => setPrintCards(cards)} />
      )}

      {printCards && <PrintSheet cards={printCards} onDone={donePrinting} />}
    </PageContainer>
  );
}

// ---- Individually: search by student ID --------------------------------------------------------

function Individual({
  initialSearch,
  canPrint,
  canEdit,
  onPrint,
}: {
  initialSearch: string;
  canPrint: boolean;
  canEdit: boolean;
  onPrint: (cards: IdCardData[]) => void;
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
                  <Button leftIcon={Printer} onClick={() => onPrint([card])}>
                    Print card
                  </Button>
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
              {!card.photo_url && <p className="text-xs text-warning">This student has no photo yet.</p>}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- By academic setup: faculty / major / batch / shift / year / semester --------------------------

function BySetup({ canPrint, onPrint }: { canPrint: boolean; onPrint: (cards: IdCardData[]) => void }) {
  const params = useSearchParams();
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

  const query = { ...filters, search: search || undefined, page, per_page: PAGE_SIZE };
  const { data, loading, error, refetch } = useRequest((signal) => idCardsApi.list(query, signal), query);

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

  const printAll = useAsyncAction(async () => {
    const all = await idCardsApi.list({ ...query, page: 1, per_page: MAX_PRINT_CARDS });
    return all.data;
  }, {
    onSuccess: (cards) => onPrint(cards),
    onError: (err) => toast.error("Could not prepare cards", { description: getErrorMessage(err) }),
  });

  const columns: DataTableColumn<IdCardData>[] = [
    {
      key: "student_code",
      header: "ID",
      className: "w-28",
      cell: (row) => <span className="font-mono text-xs font-medium tabular-nums">{row.student_code}</span>,
    },
    {
      key: "name",
      header: "Student",
      cell: (row) => (
        <div className="flex min-w-0 items-center gap-3">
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
        <div className="min-w-0 max-w-64">
          <p className="truncate">{row.major?.name_en}</p>
          <p className="truncate text-xs text-fg-muted">{row.faculty?.name_en}</p>
        </div>
      ),
    },
    { key: "shift", header: "Shift", hideBelow: "lg", cell: (row) => row.shift?.name_en ?? "" },
    {
      key: "photo",
      header: "Photo",
      cell: (row) => (
        <span className={row.photo_url ? "text-xs font-medium text-success" : "text-xs font-medium text-warning"}>{row.photo_url ? "Uploaded" : "Missing"}</span>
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
            {canPrint && (
              <Button
                leftIcon={Printer}
                disabled={total === 0}
                loading={printAll.pending}
                loadingText="Preparing…"
                onClick={() => {
                  if (total > MAX_PRINT_CARDS) {
                    toast.error("Too many cards", { description: `${total} students match. Narrow the filters to ${MAX_PRINT_CARDS} or fewer.` });
                    return;
                  }
                  void printAll.run();
                }}
              >
                Print {total > 0 ? `${total} card${total > 1 ? "s" : ""}` : "cards"}
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-7">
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
        empty={<EmptyState compact icon={IdCardIcon} title="No matching students" description="Try other filters." />}
      />
      <div className="border-t border-border px-4 py-3">
        <Pagination page={page} pageCount={data?.meta.last_page ?? 1} total={data?.meta.total} pageSize={PAGE_SIZE} onPageChange={setPage} disabled={loading} />
      </div>
    </Card>
  );
}
