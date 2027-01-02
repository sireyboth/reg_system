"use client";

import { Fragment, useState } from "react";
import { ChevronLeft, Printer, RefreshCw } from "@/components/icons";
import { Button, ErrorState, Input, LoadingSpinner } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { lettersApi, type StatusCertificationData, type StatusCorrections } from "./api";

/*
 * Page geometry. The certificate is printed on LETTERHEAD paper: the logo, the Kingdom header, the watermark and the
 * address footer are already on the paper, so none of them is drawn here. Measured from the registrar's Word sample
 * (scanned, A4). After a test print, adjust ONLY these values.
 */
const PAGE_CSS_VARIABLES = `
  --page-width: 210mm;
  --page-height: 296.8mm;      /* a hair under A4 (297mm) so Chrome never adds a blank second page */
  --margin-top: 65mm;          /* blank space for the letterhead; the Khmer title starts here */
  --margin-left: 13.7mm;       /* left edge of the Khmer labels */
  --margin-right: 6.3mm;
  --margin-bottom: 15mm;
  --number-top: 46mm;          /* "លេខ: ..." line, under the letterhead logo */
  --number-left: 13.7mm;
  --left-col: 94mm;            /* Khmer column */
  --right-col: 91mm;           /* English column */
  --col-gap: 5.3mm;
  --kh-label: 35.6mm;          /* width of the Khmer label column (values line up after it) */
  --en-label: 32mm;            /* width of the English label column */
  --kh-row: 7.4mm;             /* Khmer line pitch */
  --en-row: 7.9mm;             /* English line pitch */
  --date-left: 99.4mm;         /* date block, measured from the left margin */
  --date-width: 69mm;
`;

/*
 * Fonts: only these three. The two Khmer fonts are served from /public/fonts so every PC prints the same,
 * whether or not the font is installed there. English is Times New Roman.
 */
export const FONT_CSS = `
  @font-face { font-family: "Khmer OS Battambang"; src: url("/fonts/KhmerOSbattambang.ttf") format("truetype"); font-display: block; }
  @font-face { font-family: "Khmer OS Muol Light"; src: url("/fonts/KhmerOSmuollight.ttf") format("truetype"); font-display: block; }
`;

const FIELDS: { key: keyof StatusCorrections; label: string }[] = [
  { key: "lunar_date", label: "Khmer lunar date" },
  { key: "academic_year", label: "Academic year" },
  { key: "major_kh", label: "Major (Khmer)" },
];

/** "ក **bold** ខ" -> normal and bold parts. `bold` is the className of the bold span (Muol Light in Khmer). */
export function Rich({ text, bold }: { text: string; bold: string }) {
  return (
    <>
      {text.split("**").map((part, i) => (
        <Fragment key={i}>{i % 2 ? <span className={bold}>{part}</span> : part}</Fragment>
      ))}
    </>
  );
}

function contentToEdits(d: StatusCertificationData): StatusCorrections {
  return { lunar_date: d.content.lunar_date, academic_year: d.content.academic_year ?? "", major_kh: d.content.major_kh ?? "" };
}

export function StatusCertificationPrint({ id }: { id: number }) {
  const { can } = useAuth();
  // `applied` is what the page shows; `edits` is what staff are typing. Leaving a field applies it.
  const [typed, setTyped] = useState<StatusCorrections>({});
  const [applied, setApplied] = useState<StatusCorrections>({});
  const { data, error, refetch } = useRequest((s) => lettersApi.statusCertification(id, applied, s), [id, JSON.stringify(applied)]);
  const [actionError, setActionError] = useState<string | null>(null);

  // What the fields show and what is printed: the typed value, else the page's default.
  const edits: StatusCorrections | null = data ? { ...contentToEdits(data), ...typed } : null;

  const afterSave = () => {
    setActionError(null);
    setTyped({});
    setApplied({});
    refetch();
  };
  const print = useAsyncAction(() => lettersApi.printStatusCertification(id, edits ?? {}), {
    onSuccess: () => {
      afterSave();
      // Let the saved page render before the browser's print dialog opens.
      setTimeout(() => window.print(), 100);
    },
    onError: (err) => setActionError(getErrorMessage(err)),
  });
  const refresh = useAsyncAction(() => lettersApi.refreshStatusCertification(id, edits ?? {}), {
    onSuccess: afterSave,
    onError: (err) => setActionError(getErrorMessage(err)),
  });

  if (!data) {
    return <div className="p-10">{error ? <ErrorState error={error} onRetry={refetch} /> : <LoadingSpinner label="Preparing certificate…" />}</div>;
  }

  const canRefresh = can("letters.update") && data.can_refresh && data.frozen;
  const editable = !data.frozen || canRefresh;

  return (
    // Paper page: pin the light theme so nothing turns white-on-grey in dark mode.
    <div data-theme="light" className="min-h-dvh bg-[#e5e5e5] text-[#111] print:bg-white">
      <style>{`
        ${FONT_CSS}
        @media print {
          @page { size: A4; margin: 0; }
          :root, html, body { background: #fff !important; color-scheme: light !important; margin: 0 !important; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .sc-sheet { box-shadow: none !important; margin: 0 !important; width: 100% !important; }
        }
      `}</style>
      <div className="sticky top-0 z-10 bg-[#111] px-4 py-2 text-white print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-sm">
            <Button size="sm" variant="secondary" leftIcon={ChevronLeft} onClick={() => window.close()}>
              Back
            </Button>
            <span>
              {data.frozen ? "Saved from the first print. Later record edits do not change it." : "Not printed yet. The first print saves this content."} Print with Margins: None and Headers and footers off.
            </span>
          </div>
          <div className="flex items-center gap-2">
            {canRefresh && (
              <Button size="sm" variant="secondary" leftIcon={RefreshCw} loading={refresh.pending} onClick={() => void refresh.run()}>
                Refresh from record
              </Button>
            )}
            <Button size="sm" variant="secondary" leftIcon={Printer} loading={print.pending} onClick={() => void print.run()}>
              Print
            </Button>
          </div>
        </div>
      </div>
      {editable && edits && (
        <div className="grid gap-2 border-b border-[#ccc] bg-[#f5f5f5] px-4 py-3 text-[#111] print:hidden sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS.map((f) => (
              <Input
                key={f.key}
                label={f.label}
                value={edits[f.key] ?? ""}
                onChange={(e) => setTyped({ ...typed, [f.key]: e.target.value })}
                onBlur={() => !data.frozen && setApplied(edits)}
                error={!edits[f.key] ? "Type it before printing" : undefined}
              />
            ))}
            {data.frozen && <p className="text-xs sm:col-span-2 lg:col-span-3">Corrections to a saved certificate apply when you press Refresh from record. The signer is changed in Edit letter.</p>}
        </div>
      )}
      {actionError && <p role="alert" className="bg-[#b42318] px-4 py-2 text-sm text-white print:hidden">{actionError}</p>}
      <div className="flex justify-center py-6 print:block print:p-0">
        <StatusCertificationSheet data={data} />
      </div>
    </div>
  );
}

/** One "label: value" line, the value aligned in its own column like the Word table. */
function Row({ label, children, bold }: { label: string; children: React.ReactNode; bold?: boolean }) {
  return (
    <div className="sc-row">
      <span>{label}</span>
      <span className={bold ? "kh-bold" : undefined}>{children}</span>
    </div>
  );
}

/** The paper itself. Left column Khmer, right column English. */
export function StatusCertificationSheet({ data }: { data: StatusCertificationData }) {
  const { person: p, content: c, lines: l } = data;
  const khmerNationality = /^(khmer|cambodian)$/i.test((p.nationality ?? "").trim()) ? "ខ្មែរ" : p.nationality;

  return (
    <div className="sc-sheet">
      <style>{`.sc-sheet { ${PAGE_CSS_VARIABLES} }${SHEET_CSS}`}</style>
      <p className="sc-number">{l.number}</p>

      <div className="sc-title">
        <div className="kh-bold sc-title-kh">លិខិតបញ្ជាក់ការសិក្សា</div>
        <div className="sc-title-en">Student Status Certification</div>
        {/* The registrar's fixed ornament, the same on every certificate. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="sc-ornament" src="/status-ornament.png" alt="" />
      </div>

      <div className="sc-columns">
        <div className="kh sc-kh">
          <p className="kh-bold sc-head-kh">សាកលវិទ្យាល័យវេស្ទើន បញ្ជាក់ថា:</p>
          <Row label="ឈ្មោះ:" bold>{p.name_kh}</Row>
          <Row label="ភេទ:">{p.sex_kh}</Row>
          <Row label="អត្តលេខ:"><span className="en sc-id">{p.student_code}</span></Row>
          <Row label="សញ្ជាតិ:">{khmerNationality}</Row>
          <Row label="ថ្ងៃខែឆ្នាំកំណើត:">{l.kh_dob}</Row>
          <Row label="ទីកន្លែងកំណើត:">{p.place_of_birth_kh}</Row>
          <Row label="អាសយដ្ឋានបច្ចុប្បន្ន:">{p.current_address_kh}</Row>
          <p className="sc-para"><Rich text={l.kh_paragraph} bold="kh-bold" /></p>
          <p className="sc-para">លិខិតបញ្ជាក់នេះចេញឲ្យសាមីខ្លួនប្រើប្រាស់តាមការដែលអាចប្រើបាន។</p>
        </div>

        <div className="en sc-en">
          <p className="sc-head-en">This is to certify that:</p>
          <Row label="Name:"><b>{p.name_en}</b></Row>
          <Row label="Sex:">{p.sex_en}</Row>
          <Row label="ID:">{p.student_code}</Row>
          <Row label="Nationality:">{p.nationality}</Row>
          <Row label="Date of Birth:">{l.en_dob}</Row>
          <Row label="Place of Birth:">{p.place_of_birth_en}</Row>
          <Row label="Current Address:">{p.current_address_en}</Row>
          <p className="sc-para"><Rich text={l.en_paragraph} bold="en-bold" /></p>
          <p className="sc-para">This certification is presented to the bearer with all rights and privileges thereto pertaining.</p>
        </div>
      </div>

      <div className="sc-date">
        <p className="kh sc-date-kh">{l.lunar_date}</p>
        <p className="kh sc-date-kh">{l.kh_issue_date}</p>
        <p className="en sc-date-en">{l.en_issue_date}</p>
        {data.signer_title.kh.map((line) => (
          <p key={line} className="kh-bold sc-position-kh">
            {line}
          </p>
        ))}
        <p className="en-bold sc-position-en">{data.signer_title.en}</p>
        {/* Room for the hand signature and the stamp. */}
        {/* The extra Khmer title line of someone signing for the President comes out of this space, so the name stays put. */}
        <div className="sc-sign-space" style={{ height: `calc(20.4mm - ${(data.signer_title.kh.length - 1) * 6}mm)` }} />
        <p className="kh-bold sc-signer">{c.signer_name_kh ?? ""}</p>
      </div>
    </div>
  );
}

const SHEET_CSS = `
  .sc-sheet {
    position: relative; width: var(--page-width); height: var(--page-height); box-sizing: border-box; overflow: hidden;
    padding: var(--margin-top) var(--margin-right) var(--margin-bottom) var(--margin-left);
    background: #fff; color: #000; box-shadow: 0 2px 12px rgba(0,0,0,.3);
    font-family: "Times New Roman", Times, serif;
  }
  .sc-sheet p { margin: 0; }
  /* Khmer text: Battambang for the body, Muol Light for titles and bold values. English: Times New Roman. */
  .sc-sheet .kh { font-family: "Khmer OS Battambang", "Times New Roman", serif; }
  .sc-sheet .kh-bold { font-family: "Khmer OS Muol Light", "Khmer OS Battambang", serif; font-weight: normal; }
  .sc-sheet .en { font-family: "Times New Roman", Times, serif; }
  .sc-sheet .en-bold { font-family: "Times New Roman", Times, serif; font-weight: bold; }

  .sc-number { position: absolute; top: var(--number-top); left: var(--number-left); font-family: "Khmer OS Battambang", serif; font-size: 9pt; line-height: 6mm; white-space: nowrap; padding-top: 3px;}

  .sc-title { text-align: center; margin-right: 7.4mm; } /* centre on the page, not on the padded box */
  .sc-title-kh { font-size: 19pt; line-height: 10mm; letter-spacing: 0.9mm; }
  .sc-title-en { font-family: "Times New Roman", Times, serif; font-weight: bold; font-size: 18.5pt; line-height: 8.5mm; }
  .sc-ornament { display: block; width: 26mm; height: auto; margin: 1.5mm auto 0; }

  .sc-columns { display: grid; grid-template-columns: var(--left-col) var(--right-col); column-gap: var(--col-gap); align-items: start; margin-top: 2.4mm; }
  .sc-kh { font-size: 11.2pt; line-height: var(--kh-row); }
  .sc-en { font-size: 12.5pt; line-height: var(--en-row); }
  /* The ID in the Khmer column looks like the English one. line-height 1 keeps the Khmer row height. */
  .sc-kh .sc-id { font-size: 12.5pt; line-height: 1; }
  .sc-row { display: grid; overflow-wrap: break-word; }
  .sc-kh .sc-row { grid-template-columns: var(--kh-label) 1fr; }
  .sc-en .sc-row { grid-template-columns: var(--en-label) 1fr; }
  .sc-head-kh { font-size: 11.1pt; padding-left: 9.3mm; margin-bottom: 2.7mm; }
  .sc-head-en { font-size: 16pt; padding-left: 8mm; margin-bottom: 0.5mm; }
  /* The paragraphs continue straight after the last row, like the Word sample. Left-aligned (not justified). */
  .sc-para { overflow-wrap: break-word; }

  .sc-date { width: var(--date-width); margin-left: var(--date-left); margin-top: 4px; text-align: center; white-space: nowrap; }
  .sc-date-kh { font-size: 9pt; line-height: 6mm; }
  .sc-date-en { font-size: 10pt; line-height: 6mm; }
  .sc-position-kh { font-size: 10pt; line-height: 6mm; }
  .sc-position-en { font-size: 11pt; line-height: 6mm; padding-left: 1mm;}
  .sc-sign-space { height: 20.4mm; }
  /* Every signer's name is centred under their title, in the date block's centre line. */
  .sc-signer { font-size: 10pt; line-height: 6mm; text-align: center; white-space: nowrap; padding-left: 28.5mm;}
`;
