"use client";

import { useState } from "react";
import { Download, FileText, Pencil, Plus, TriangleExclamationPoint, Upload } from "@/components/icons";
import { Button, Card, Input, Modal, PageContainer, PageHeader, Pagination, SearchInput, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { downloadFile } from "@/features/students/api";
import { ChoiceSelect, useLookups } from "@/features/students/shared";
import { useAuth } from "@/providers/auth-provider";
import { lettersApi, type LetterFilters, type Numbering } from "./api";
import { LetterImportModal } from "./import-modal";
import { LetterFormModal } from "./letter-form-modal";
import { LetterTable } from "./letter-table";
import { CERTIFICATE_TYPES, letterCampusOptions, letterTypeOptions, STATUS_LABEL } from "./shared";

/** Outgoing Letters register (លិខិតចុះលេខ): every letter number, who it is for and where it stands. */
export function LettersView() {
  const { can } = useAuth();
  const toast = useToast();
  const lookups = useLookups();
  const L = lookups.data;
  const [filters, setFilters] = useState<LetterFilters>({});
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [settingStart, setSettingStart] = useState<Numbering | null>(null);

  const query = { ...filters, page };
  const { data, loading, error, refetch } = useRequest((signal) => lettersApi.list(query, signal), query);
  const setFilter = (key: keyof LetterFilters) => (value: string) => {
    setFilters((f) => ({ ...f, [key]: value || undefined }));
    setPage(1);
  };
  const filtered = Object.values(filters).some(Boolean);
  const numbering = data?.numbering;

  return (
    <PageContainer>
      <PageHeader
        title="Outgoing Letters"
        description="លិខិតចុះលេខ · Every outgoing letter and certificate, numbered."
        actions={
          <>
            {can("letters.import") && (
              <Button variant="outline" leftIcon={Upload} onClick={() => setImporting(true)}>
                Import
              </Button>
            )}
            {can("letters.export") && (
              <Button variant="outline" leftIcon={Download} onClick={() => setExporting(true)}>
                Export month
              </Button>
            )}
            {can("letters.create") && (
              <Button leftIcon={Plus} onClick={() => setAdding(true)}>
                Add letter
              </Button>
            )}
          </>
        }
      />

      <Card flush>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 text-sm">
          <p>
            Next number{numbering ? ` for ${numbering.year}` : ""}: <span className="font-mono text-base font-semibold">{numbering?.next ?? "…"}</span>
          </p>
          {can("letters.update") && numbering && (
            <Button size="sm" variant="ghost" leftIcon={Pencil} onClick={() => setSettingStart(numbering)}>
              Set starting number
            </Button>
          )}
        </div>

        {/* Old one-time letters with no record cannot count toward the one-time rule: show how many, and list them. */}
        {(!!data?.unlinked_one_time || filters.unlinked_one_time) && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-warning/40 bg-warning-soft px-4 py-2.5 text-sm text-warning-soft-fg">
            <p className="flex items-center gap-2">
              <TriangleExclamationPoint className="size-4 shrink-0" aria-hidden="true" />
              <span>
                <span className="font-semibold">{data?.unlinked_one_time ?? 0}</span> one-time {data?.unlinked_one_time === 1 ? "letter has" : "letters have"} no certificate
                record, so {data?.unlinked_one_time === 1 ? "it does" : "they do"} not count yet. Use &quot;Link to record&quot; on each row.
              </span>
            </p>
            <Button size="sm" variant="outline" onClick={() => setFilter("unlinked_one_time")(filters.unlinked_one_time ? "" : "1")}>
              {filters.unlinked_one_time ? "Show all letters" : "Show them"}
            </Button>
          </div>
        )}

        {/* The important documents get a tab; each tab also lists that document's copies. */}
        <div role="tablist" aria-label="Document" className="flex gap-1 overflow-x-auto border-b border-border px-4 pt-2">
          {[{ value: "", label: "All" }, ...CERTIFICATE_TYPES.map((code) => ({ value: code, label: L?.options.letter_type.find((o) => o.code === code)?.name_en ?? code }))].map((tab) => {
            const active = (filters.document ?? "") === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter("document")(tab.value)}
                className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium transition-colors ${active ? "border-primary text-fg" : "border-transparent text-fg-muted hover:text-fg"}`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-2 lg:grid-cols-6">
          <SearchInput className="sm:col-span-2" placeholder="Search number, name or ID…" onSearch={setFilter("search")} debounceMs={300} />
          <Input aria-label="Month" type="month" value={filters.month ?? ""} onChange={(e) => setFilter("month")(e.target.value)} />
          <ChoiceSelect aria-label="Letter type" emptyLabel="All types" value={filters.letter_type ?? ""} onChange={setFilter("letter_type")} options={letterTypeOptions(L)} />
          <ChoiceSelect
            aria-label="Status"
            emptyLabel="Any status"
            value={filters.status ?? ""}
            onChange={setFilter("status")}
            options={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))}
          />
          <div className="grid grid-cols-2 gap-3">
            <ChoiceSelect
              aria-label="Campus"
              emptyLabel="All campuses"
              value={filters.campus_id ?? ""}
              onChange={setFilter("campus_id")}
              options={letterCampusOptions(L)}
            />
            <ChoiceSelect aria-label="Urgent" emptyLabel="Urgent?" value={filters.urgent ?? ""} onChange={setFilter("urgent")} options={[{ value: "1", label: "Urgent only" }, { value: "0", label: "Not urgent" }]} />
          </div>
        </div>

        <LetterTable
          letters={data?.data}
          lookups={L}
          loading={loading}
          error={error}
          onRetry={refetch}
          onChanged={refetch}
          emptyTitle={filtered ? "No matching letters" : "No letters yet"}
        />
        <div className="border-t border-border px-4 py-3">
          <Pagination page={page} pageCount={data?.last_page ?? 1} total={data?.total} pageSize={50} onPageChange={setPage} disabled={loading} />
        </div>
      </Card>

      {adding && (
        <LetterFormModal
          letter={null}
          lookups={L}
          onClose={() => setAdding(false)}
          onSaved={(l) => {
            setAdding(false);
            toast.success(`Number ${l.reference} taken`, { description: l.person.name ?? l.recipient ?? undefined });
            refetch();
          }}
        />
      )}
      {importing && <LetterImportModal onClose={() => setImporting(false)} onImported={refetch} />}
      {exporting && <ExportModal onClose={() => setExporting(false)} />}
      {settingStart && (
        <StartNumberModal
          numbering={settingStart}
          onClose={() => setSettingStart(null)}
          onSaved={() => {
            setSettingStart(null);
            toast.success("Starting number saved");
            refetch();
          }}
        />
      )}
    </PageContainer>
  );
}

function ExportModal({ onClose }: { onClose: () => void }) {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const toast = useToast();
  const run = useAsyncAction(() => downloadFile("/letters/export", { month }, `outgoing-letters-${month}.xlsx`), {
    onSuccess: onClose,
    onError: (err) => toast.error("Export failed", { description: getErrorMessage(err) }),
  });

  return (
    <Modal
      open
      title="Export a month"
      description="Every letter created in the month, with the old sheet's columns, as an Excel file."
      onClose={onClose}
      dismissible={!run.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={run.pending}>
            Cancel
          </Button>
          <Button leftIcon={FileText} onClick={() => void run.run()} loading={run.pending} loadingText="Exporting…" disabled={!month}>
            Export
          </Button>
        </>
      }
    >
      <Input label="Month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
    </Modal>
  );
}

/** The number a year starts from (switch-over from the sheet). It cannot go below a number already used. */
function StartNumberModal({ numbering, onClose, onSaved }: { numbering: Numbering; onClose: () => void; onSaved: () => void }) {
  const [start, setStart] = useState(String(numbering.next_number).padStart(4, "0"));
  const { run, pending, error } = useAsyncAction(() => lettersApi.setStart(numbering.year, Number(start)), { onSuccess: onSaved });
  const message = error instanceof ApiError ? (error.fieldError("start") ?? getErrorMessage(error)) : error ? getErrorMessage(error) : undefined;

  return (
    <Modal
      open
      title={`Starting number for ${numbering.year}`}
      description="The next letter takes this number. Use it once, to continue from where the old sheet stopped."
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={() => void run()} loading={pending} loadingText="Saving…" disabled={!start || Number(start) < 1}>
            Save
          </Button>
        </>
      }
    >
      <Input label="Next number" inputMode="numeric" placeholder="0001" value={start} onChange={(e) => setStart(e.target.value.replace(/\D/g, ""))} error={message} />
    </Modal>
  );
}
