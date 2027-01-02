"use client";

import { useState } from "react";
import { ChevronLeft, Printer, RefreshCw } from "@/components/icons";
import { Button, ErrorState, Input, LoadingSpinner } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { lettersApi, type ProvisionalCorrections, type ProvisionalData } from "./api";
import { FONT_CSS, Rich } from "./status-certification-print";

/*
 * Page geometry. Like the Status Certification, this is printed on LETTERHEAD paper: the border, logo, Kingdom header,
 * watermark and address footer are already on the paper, so none of them is drawn here. Measured from the registrar's
 * scanned work copy (A4). After a test print, adjust ONLY these values.
 */
const PAGE_CSS_VARIABLES = `
  --page-width: 210mm;
  --page-height: 296.8mm;      /* a hair under A4 (297mm) so Chrome never adds a blank second page */
  --margin-top: 89mm;          /* blank space for the letterhead; the Khmer title starts here */
  --margin-left: 28.7mm;       /* left edge of the Khmer labels */
  --margin-right: 28.3mm;
  --margin-bottom: 15mm;
  --number-top: 81.2mm;          /* "លេខ: ..." line, under the letterhead logo */
  --number-left: 31.5mm;
  --left-col: 73mm;            /* Khmer column */
  --right-col: 73mm;           /* English column */
  --col-gap: 3.5mm;
  --kh-label: 24.5mm;          /* width of the Khmer label column (values line up after it) */
  --en-label: 25mm;            /* width of the English label column; "Place of Birth:" must fit on one line */
  --row: 6.2mm;                /* line pitch of the rows and paragraphs */
  --date-left: 74mm;         /* date block, measured from the left margin */
  --date-width: 74mm;
  --photo-left: 34mm;          /* the empty frame for the stuck-on 4x6 photo */
  --photo-top: 195mm;          /* midway between the last Khmer line (exam date) and the note */
  --photo-width: 22mm;
  --photo-height: 30mm;
  --note-left: 30mm;           /* "Note: this certificate is issued once only." */
  --note-top: 237.5mm;
`;

const FIELDS: { key: keyof ProvisionalCorrections; label: string; type?: string }[] = [
  { key: "exam_date", label: "Date of comprehensive exam", type: "date" },
  { key: "lunar_date", label: "Khmer lunar date" },
  { key: "major_kh", label: "Major (Khmer)" },
];

/** Majors whose full name is too long for the English column: its letters are squeezed to stay on the "majoring in" line. */
const LONG_MAJORS = ["teaching english to speakers of other languages"];

function contentToEdits(d: ProvisionalData): ProvisionalCorrections {
  return { lunar_date: d.content.lunar_date, major_kh: d.content.major_kh ?? "", exam_date: d.content.exam_date ?? "" };
}

export function ProvisionalPrint({ id }: { id: number }) {
  const { can } = useAuth();
  // `applied` is what the page shows; `typed` is what staff are typing. Leaving a field applies it.
  const [typed, setTyped] = useState<ProvisionalCorrections>({});
  const [applied, setApplied] = useState<ProvisionalCorrections>({});
  const { data, error, refetch } = useRequest((s) => lettersApi.provisional(id, applied, s), [id, JSON.stringify(applied)]);
  const [actionError, setActionError] = useState<string | null>(null);

  // What the fields show and what is printed: the typed value, else the page's default.
  const edits: ProvisionalCorrections | null = data ? { ...contentToEdits(data), ...typed } : null;

  const afterSave = () => {
    setActionError(null);
    setTyped({});
    setApplied({});
    refetch();
  };
  const print = useAsyncAction(() => lettersApi.printProvisional(id, edits ?? {}), {
    onSuccess: () => {
      afterSave();
      // Let the saved page render before the browser's print dialog opens.
      setTimeout(() => window.print(), 100);
    },
    onError: (err) => setActionError(getErrorMessage(err)),
  });
  const refresh = useAsyncAction(() => lettersApi.refreshProvisional(id, edits ?? {}), {
    onSuccess: afterSave,
    onError: (err) => setActionError(getErrorMessage(err)),
  });

  const type = (key: keyof ProvisionalCorrections, value: string) => {
    setTyped({ ...typed, [key]: value });
    // Saved at once, not on blur: staff may reload while still in the field. The year check skips the
    // half-typed values a date input reports (0002, 0020, 0202) before reaching the real year.
    if (key === "exam_date" && value.startsWith("20") && can("letters.update")) {
      lettersApi.saveProvisionalExamDate(id, value).then(
        () => setActionError(null),
        (err) => setActionError(getErrorMessage(err)),
      );
    }
  };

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
          .pv-sheet { box-shadow: none !important; margin: 0 !important; width: 100% !important; }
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
              type={f.type}
              value={edits[f.key] ?? ""}
              onChange={(e) => type(f.key, e.target.value)}
              onBlur={() => !data.frozen && setApplied(edits)}
              error={!edits[f.key] ? "Type it before printing" : undefined}
            />
          ))}
          {data.frozen && <p className="text-xs sm:col-span-2 lg:col-span-3">Corrections to a saved certificate apply when you press Refresh from record. The signer is changed in Edit letter.</p>}
        </div>
      )}
      {actionError && <p role="alert" className="bg-[#b42318] px-4 py-2 text-sm text-white print:hidden">{actionError}</p>}
      <div className="flex justify-center py-6 print:block print:p-0">
        <ProvisionalSheet data={data} />
      </div>
    </div>
  );
}

/** One "label: value" line, the value aligned in its own column like the sample. */
function Row({ label, children, bold }: { label: string; children: React.ReactNode; bold?: boolean }) {
  return (
    <div className="pv-row">
      <span>{label}</span>
      <span className={bold ? "kh-bold" : undefined}>{children}</span>
    </div>
  );
}

/** Starts a new line before `phrase`, where the work copy breaks it. The phrases come from the wording in ProvisionalBuilder. */
function breakBefore(text: string, phrase: string) {
  return text.replace(` ${phrase}`, `\n${phrase}`);
}

/**
 * A line tightened to exactly the column width (same letter height), so it stays inside the letterhead's right border.
 * SVG because textLength fits the glyphs to a width, on screen and in print. `**bold**` as in Rich.
 */
function FitLine({ text, className = "" }: { text: string; className?: string }) {
  return (
    <svg className={`pv-fit ${className}`} role="img" aria-label={text.replaceAll("**", "")}>
      <text x="0" y="100%" textLength="100%" lengthAdjust="spacingAndGlyphs">
        {text.split("**").map((part, i) => (
          <tspan key={i} className={i % 2 ? "en-bold" : undefined}>
            {part}
          </tspan>
        ))}
      </text>
    </svg>
  );
}

/**
 * The English "has successfully fulfilled..." paragraph, broken like the work copy. A long major name is squeezed
 * sideways (same letter height) to fit beside "majoring in".
 */
function EnglishParagraph({ text, major }: { text: string; major: string | null }) {
  const [intro, degree] = breakBefore(text.split(" majoring in ")[0], "university to be").split("\n");
  const isLong = LONG_MAJORS.includes((major ?? "").trim().toLowerCase());

  return (
    <p className="pv-para">
      <FitLine text={intro} />
      <br />
      <FitLine text={degree ?? ""} />
      <br />
      {/* The squeezed line never wraps, so the full stop cannot drop to a line of its own when .pv-major is widened. */}
      <span className={isLong ? "pv-major-line" : undefined}>
        majoring in{" "}
        {isLong ? (
          // SVG because textLength fits the glyphs to an exact width, on screen and in print.
          <svg className="pv-major" role="img" aria-label={major ?? ""}>
            <text x="0" y="100%" textLength="100%" lengthAdjust="spacingAndGlyphs">
              {major}
            </text>
          </svg>
        ) : (
          <span className="en-bold">{major}</span>
        )}
        .
      </span>
    </p>
  );
}

/** The paper itself. Left column Khmer, right column English. */
export function ProvisionalSheet({ data }: { data: ProvisionalData }) {
  const { person: p, content: c, lines: l } = data;
  const khmerNationality = /^(khmer|cambodian)$/i.test((p.nationality ?? "").trim()) ? "ខ្មែរ" : p.nationality;

  return (
    <div className="pv-sheet">
      <style>{`.pv-sheet { ${PAGE_CSS_VARIABLES} }${SHEET_CSS}`}</style>
      <p className="pv-number">{l.number}</p>

      <div className="pv-title">
        <div className="kh-bold pv-title-kh">វិញ្ញាបនបត្របណ្ដោះអាសន្ន</div>
        {/* The sample's English title is a blackletter display font we do not have: bold Times stands in for it. */}
        <div className="pv-title-en">Provisional Certificate</div>
        {/* The registrar's fixed ornament, the same on every certificate. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="pv-ornament" src="/status-ornament.png" alt="" />
      </div>

      <div className="pv-columns">
        <div className="kh pv-kh">
          <p className="kh-bold pv-head-kh">សាកលវិទ្យាល័យវេស្ទើន បញ្ជាក់ថា:</p>
          <Row label="ឈ្មោះ:" bold>{p.name_kh}</Row>
          <Row label="ភេទ:">{p.sex_kh}</Row>
          <Row label="សញ្ជាតិ:">{khmerNationality}</Row>
          <Row label="ថ្ងៃខែឆ្នាំកំណើត:">{l.kh_dob}</Row>
          <Row label="ទីកន្លែងកំណើត:">{p.place_of_birth_kh}</Row>
          <p className="pv-para pv-breaks"><Rich text={breakBefore(breakBefore(l.kh_paragraph, "ដើម្បី"), "ឯកទេស")} bold="kh-bold" /></p>
          <p>
              វិញ្ញាបនបត្រនេះចេញឲ្យសាមីខ្លួនប្រើប្រាស់តាមការ
              <br />
              ដែលអាចប្រើបាន។
            </p>
          <p>{l.kh_exam}</p>
        </div>

        <div className="en pv-en">
          <p className="pv-head-en">This is to certify that:</p>
          <Row label="Name:"><b>{p.name_en}</b></Row>
          <Row label="Sex:">{p.sex_en}</Row>
          <Row label="Nationality:">{p.nationality}</Row>
          <Row label="Date of Birth:">{l.en_dob}</Row>
          <Row label="Place of Birth:">{p.place_of_birth_en}</Row>
          <EnglishParagraph text={l.en_paragraph} major={p.major_en} />
          <p>This certificate is presented to the bearer with all rights and privileges thereto pertaining.</p>
          <p>{l.en_exam && <FitLine text={l.en_exam} className="pv-exam" />}</p>
        </div>
      </div>

      <div className="pv-date">
        <p className="kh pv-date-kh">{l.lunar_date}</p>
        <p className="kh pv-date-kh">{l.kh_issue_date}</p>
        <p className="en pv-date-en">{l.en_issue_date}</p>
        {data.signer_title.kh.map((line) => (
          <p key={line} className="kh-bold pv-position-kh">
            {line}
          </p>
        ))}
        <p className="en-bold pv-position-en">{data.signer_title.en}</p>
        {/* Room for the hand signature and the stamp. The extra Khmer title line of someone signing for the President comes out of this space, so the name stays put. */}
        <div style={{ height: `calc(12.5mm - ${(data.signer_title.kh.length - 1) * 5}mm)` }} />
        <p className="kh-bold pv-signer">{c.signer_name_kh ?? ""}</p>
      </div>

      <div className="pv-photo kh">៤ x ៦</div>
      <p className="pv-note">
        <span className="kh-bold">កំណត់សំគាល់៖</span> <span className="kh">វិញ្ញាបនបត្រនេះចេញជូនបានតែម្តងគត់។</span>
        <br />
        <b className="en">Note:</b> <span className="en">This certificate is issued once only.</span>
      </p>
    </div>
  );
}

const SHEET_CSS = `
  .pv-sheet {
    position: relative; width: var(--page-width); height: var(--page-height); box-sizing: border-box; overflow: hidden;
    padding: var(--margin-top) var(--margin-right) var(--margin-bottom) var(--margin-left);
    background: #fff; color: #000; box-shadow: 0 2px 12px rgba(0,0,0,.3);
    font-family: "Times New Roman", Times, serif;
  }
  .pv-sheet p { margin: 0; }
  /* Khmer text: Battambang for the body, Muol Light for titles and bold values. English: Times New Roman. */
  .pv-sheet .kh { font-family: "Khmer OS Battambang", "Times New Roman", serif; font-size: 9.5pt; }
  .pv-sheet .kh-bold { font-family: "Khmer OS Muol Light", "Khmer OS Battambang", serif; font-weight: normal;}
  .pv-sheet .en { font-family: "Times New Roman", Times, serif; font-size: 11pt; }
  .pv-sheet .en-bold { font-family: "Times New Roman", Times, serif; font-weight: bold;  }

  .pv-number { position: absolute; top: var(--number-top); left: var(--number-left); font-family: "Khmer OS Battambang", serif; font-size: 9pt; line-height: 6mm; white-space: nowrap; padding-top: 3px; }

  .pv-title { text-align: center; margin-right: 2.5mm; } /* keeps the title where it was: the columns sit further left */
  .pv-title-kh { font-size: 15pt; line-height: 10mm;  }
  .pv-title-en { font-family: "Old English Text MT", Times, serif; font-weight: bold; font-size: 22pt; line-height: 8.5mm; }
  .pv-ornament { display: block; width: 25mm; height: auto; margin: 1.5mm auto 0; }

  .pv-columns { display: grid; grid-template-columns: var(--left-col) var(--right-col); column-gap: var(--col-gap); align-items: start; margin-top: -1.5mm; }
  .pv-sheet .pv-kh { font-size: 9pt; line-height: var(--row); }
  .pv-sheet .pv-en { font-size: 10pt; line-height: var(--row); }
  .pv-row { display: grid; overflow-wrap: break-word; }
  .pv-kh .pv-row { grid-template-columns: var(--kh-label) 1fr; }
  .pv-en .pv-row { grid-template-columns: var(--en-label) 1fr; font-size: 10pt; }
  .pv-head-kh { font-size: 10.5pt; margin-bottom: 1mm; padding-left: 8px; }
  .pv-head-en { font-size: 14pt; font-weight: bold; margin-bottom: 0.5mm; padding-left: 8px;}
  .pv-para { overflow-wrap: break-word; }
  /* The English paragraphs (not the heading or the label rows). */
  .pv-en > p:not(.pv-head-en) { font-size: 10pt; }
  /* The forced breaks above; a line that is still too long wraps as usual. */
  .pv-breaks { white-space: pre-line; }
  .pv-fit { display: inline-block; vertical-align: baseline; width: 100%; height: 1em; overflow: visible; fill: currentColor; }
  /* The exam date is set tighter than the other lines. */
  .pv-exam { width: 71.8mm; }
  .pv-major-line { white-space: nowrap; }
  .pv-major { display: inline-block; vertical-align: baseline; width: 54.7mm; height: 1em; overflow: visible; font-weight: bold; fill: currentColor; }

  .pv-date { width: var(--date-width); margin-left: var(--date-left); margin-top: 1mm; text-align: center; white-space: nowrap; padding-right: 12px; }
  /* Flex keeps a lunar date wider than the block centred on it; text-align alone lets it spill to the right only. */
  .pv-sheet .pv-date-kh { display: flex; justify-content: center; line-height: 5mm; font-size: 8pt; padding-left: 8pt;}
  .pv-sheet .pv-date-en { font-size: 9pt; line-height: 5mm; padding-left: 4pt;}
  .pv-position-kh { font-size: 10pt; line-height: 5mm; }
  .pv-position-en { font-size: 11pt; line-height: 5mm; }
  /* Signer name sits well right of the title's centre line, as on the work copy. */
  .pv-signer { font-size: 10pt; line-height: 5mm; padding-left: 36mm; padding-top: 3  mm; }

  .pv-photo { position: absolute; left: var(--photo-left); top: var(--photo-top); width: var(--photo-width); height: var(--photo-height); box-sizing: border-box; border: 0.3mm solid #000; display: flex; align-items: flex-end; justify-content: center; padding-bottom: 3mm; font-size: 11pt; }
  .pv-note { position: absolute; left: var(--note-left); top: var(--note-top); font-size: 9.5pt; line-height: 5.5mm; }
`;
