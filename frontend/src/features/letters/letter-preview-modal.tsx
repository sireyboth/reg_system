"use client";

import { Printer } from "@/components/icons";
import { Button, ErrorState, LoadingSpinner, Modal } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { lettersApi, type Letter } from "./api";
import { ProvisionalSheet } from "./provisional-print";
import { letterTypeLabel, openPrintPage, printableDocument, type PrintableDocument } from "./shared";
import { FONT_CSS, StatusCertificationSheet } from "./status-certification-print";
import { TranscriptSheet } from "./transcript-print";

type Preview = {
  sheet: React.ReactNode;
  /** True once the first print saved the content. */
  frozen: boolean;
  /** Values the system could not find: staff type them on the print page. */
  missing: string[];
};

/** Loads the document with the read-only endpoints, never the print ones: those save the content and the print date. */
async function loadPreview(id: number, path: PrintableDocument["path"], signal: AbortSignal): Promise<Preview> {
  if (path === "transcript") {
    const data = await lettersApi.transcript(id, signal);
    return { sheet: <TranscriptSheet data={data} />, frozen: data.frozen, missing: [] };
  }
  if (path === "status-certification") {
    const data = await lettersApi.statusCertification(id, {}, signal);
    const missing = [!data.content.academic_year && "Academic year", !data.content.major_kh && "Major (Khmer)"];
    return { sheet: <StatusCertificationSheet data={data} />, frozen: data.frozen, missing: missing.filter((m) => m !== false) };
  }
  const data = await lettersApi.provisional(id, {}, signal);
  const missing = [!data.content.exam_date && "Date of comprehensive exam", !data.content.major_kh && "Major (Khmer)"];
  return { sheet: <ProvisionalSheet data={data} />, frozen: data.frozen, missing: missing.filter((m) => m !== false) };
}

/** The document exactly as it will print, to check it before opening the print page. Looking at it saves nothing. */
export function LetterPreviewModal({ letter, onClose }: { letter: Letter; onClose: () => void }) {
  const document = printableDocument(letter);
  const { data, error, refetch } = useRequest((signal) => loadPreview(letter.id, document!.path, signal), [letter.id, document?.path], { enabled: document !== null });
  if (!document) return null;

  return (
    <Modal
      open
      size="xl"
      title={`Preview · ${letterTypeLabel(letter)} ${letter.reference}`}
      description={
        data?.frozen
          ? "Saved from the first print. Later record edits do not change it."
          : "Not printed yet. Previewing saves nothing. The blank space at the top is for the letterhead paper."
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button
            leftIcon={Printer}
            disabled={!data}
            onClick={() => {
              openPrintPage(letter.id, document);
              onClose();
            }}
          >
            Open print page
          </Button>
        </>
      }
    >
      {data ? (
        <>
          {data.missing.length > 0 && (
            <p role="status" className="mb-3 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-soft-fg">
              Missing: {data.missing.join(", ")}. Type it on the print page before printing.
            </p>
          )}
          <style>{FONT_CSS}</style>
          {/* The sheet keeps its real A4 size, so phones scroll it sideways. Light theme: it is paper. */}
          <div data-theme="light" className="overflow-x-auto bg-[#e5e5e5] py-4">
            <div className="mx-auto w-fit">{data.sheet}</div>
          </div>
        </>
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : (
        <LoadingSpinner label="Preparing preview…" />
      )}
    </Modal>
  );
}
