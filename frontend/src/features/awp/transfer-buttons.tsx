"use client";

import { useState } from "react";
import { Button, Input, Modal, useToast } from "@/components/ui";
import { Callout } from "@/features/exams/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { awpApi, UNITS, type ImportReport } from "./api";

/** Export and import of one unit, or of the whole plan when no unit is given. */
export function TransferButtons({ year, unit, canImport, onImported }: { year: number; unit?: number; canImport: boolean; onImported: () => void }) {
  const toast = useToast();
  const [importing, setImporting] = useState(false);
  const download = useAsyncAction(async () => {
    try {
      await awpApi.export(year, unit);
    } catch (e) {
      toast.error("Could not export", { description: getErrorMessage(e) });
    }
  });

  return (
    <>
      <Button variant="outline" onClick={() => void download.run()} loading={download.pending}>Export Excel</Button>
      {canImport && <Button variant="outline" onClick={() => setImporting(true)}>Import Excel</Button>}
      {importing && <ImportModal year={year} unit={unit} onClose={() => setImporting(false)} onImported={onImported} />}
    </>
  );
}

/** Choose the file, see what it would change, then save. */
function ImportModal({ year, unit, onClose, onImported }: { year: number; unit?: number; onClose: () => void; onImported: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const preview = useAsyncAction((f: File) => awpApi.import(f, year, unit, true), { onSuccess: setReport });
  const save = useAsyncAction(() => awpApi.import(file!, year, unit, false), {
    onSuccess: (r) => {
      toast.success(`${r.added} added, ${r.updated} updated`);
      onImported();
      onClose();
    },
  });
  const pending = preview.pending || save.pending;
  const error = save.error ?? preview.error;

  return (
    <Modal
      open
      size="lg"
      title={unit ? `Import ${UNITS[unit]}, ${year}` : `Import the work plan ${year}`}
      description={`Use an exported file: change it in Excel, then choose it here. ${unit ? "Only this team's tab is read." : "Every tab you may edit is read."}`}
      onClose={onClose}
      dismissible={!pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button onClick={() => void save.run()} loading={save.pending} disabled={!report || !(report.added + report.updated) || preview.pending}>Save changes</Button>
        </>
      }
    >
      <div className="space-y-3">
        <Input
          id="awp-file"
          type="file"
          label="Excel file (.xlsx)"
          accept=".xlsx"
          disabled={pending}
          onChange={(e) => {
            const chosen = e.target.files?.[0] ?? null;
            setFile(chosen);
            setReport(null);
            preview.reset();
            save.reset();
            if (chosen) void preview.run(chosen);
          }}
        />
        {preview.pending && <p className="text-sm text-fg-muted">Reading the file…</p>}
        {!!error && <Callout tone="danger">{getErrorMessage(error)}</Callout>}
        {report && (
          <>
            <Callout tone="info" title={`${report.added} to add, ${report.updated} to change, ${report.unchanged} the same`}>
              Changed rows take the values of the file, also where someone changed them after it was exported.
              Activities missing from the file are not removed.
              {report.other_units > 0 && ` ${report.other_units} rows of other teams are left out.`}
            </Callout>
            {report.problems.length > 0 && (
              <Callout tone="warning" title={`${report.problems.length} rows to check`}>
                <ul className="max-h-40 overflow-y-auto">
                  {report.problems.map((p, i) => <li key={i}>{p}</li>)}
                </ul>
              </Callout>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
