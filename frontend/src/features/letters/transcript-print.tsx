"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, Printer, RefreshCw } from "@/components/icons";
import { Button, ErrorState, LoadingSpinner } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { lettersApi, type TranscriptData, type TranscriptRow } from "./api";

/*
 * Page geometry. The transcript is printed on pre-printed letterhead paper, so the top stays blank.
 * After a test print, adjust ONLY these values. The Excel prints at 79%, so every height and font size
 * below is the Excel size multiplied by --k (starts at START_SCALE). The page lowers --k automatically
 * when a long record would not fit on one A4 sheet.
 */
const START_SCALE = 0.79;
const MIN_SCALE = 0.5;
const PAGE_CSS_VARIABLES = `
  --page-width: 210mm;
  --page-height: 296.8mm;      /* a hair under A4 (297mm) so Chrome never adds a blank second page */
  --margin-top: 1.95in;        /* blank space for the letterhead (measured on the registrar's sample PDF) */
  --margin-left: 0.38in;
  --margin-right: 0.38in;
  --margin-bottom: 0.3in;
  --k: ${START_SCALE};         /* scale, set by the page */
  --font: 12pt;
  --title-font: 19pt;
  --ref-font: 8pt;
  --title-h: 25pt;
  --detail-h: 19pt;            /* each of the 5 details rows */
  --head-h: 31pt;              /* year header, 2 lines */
  --row-h: 17.7pt;             /* course rows */
  --total-h: 11.5pt;
  --foot-h: 14pt;
  --bar-h: 3pt;
  --bar-color: #c3d69b;
`;

/**
 * The student's copy does not show Percent Grade and Grade point (the registrar's decision), so those two columns are
 * hidden. Set to true to print the full 12-column Excel format again; the data is still in the saved rows.
 */
const SHOW_SCORE_COLUMNS = false;
/** Excel column widths (relative): Sem I code / title / CR / [Percent / Grade point /] GRD, then the same for Sem II. */
const SEMESTER_WIDTHS = (titleWidth: number, crWidth: number, percentWidth: number, pointWidth: number, grdWidth: number) => [
  11.4, titleWidth, crWidth, ...(SHOW_SCORE_COLUMNS ? [percentWidth, pointWidth] : []), grdWidth,
];
const COLUMN_WIDTHS = [...SEMESTER_WIDTHS(35.6, 5.7, 9.1, 6.7, 6.7), ...SEMESTER_WIDTHS(41.1, 6.9, 8.1, 6.9, 6.7)];
const COLUMN_TOTAL = COLUMN_WIDTHS.reduce((a, b) => a + b, 0);
const COLUMNS = COLUMN_WIDTHS.length;
/** Columns of one semester (6 with the score columns, 4 without). */
const HALF = COLUMNS / 2;
/** Details block: left = columns 1-2, middle = the next HALF - 1 columns, right = the Semester II title, CR and GRD columns. */
const MIDDLE = HALF - 1;
const COURSE_ROWS_OF_TRANSFER = 5;
const ROMAN = ["", "I", "II", "III", "IV"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2004-12-28" -> "December 28, 2004" (no Date object: a time zone must never move the day). */
function longDate(iso: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : "";
}

/** Stored as M/F or Male/Female; the paper always says Male / Female. */
function sexLabel(value: string | null): string {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "m" || v === "male") return "Male";
  if (v === "f" || v === "female") return "Female";
  return value ?? "";
}

/** Joins the last two words with a non-breaking space, so a wrapped major never leaves "Languages" alone on a line. */
function keepLastWordsTogether(text: string | null): string {
  return (text ?? "").trim().replace(/\s+(\S+)$/, "\u00a0$1");
}

export function TranscriptPrint({ id }: { id: number }) {
  const { can } = useAuth();
  const { data, error, refetch } = useRequest((s) => lettersApi.transcript(id, s), id);
  const [actionError, setActionError] = useState<string | null>(null);

  // The first print saves the rows, so the paper and every later print match. Print only after that succeeded.
  const print = useAsyncAction(() => lettersApi.printTranscript(id), {
    onSuccess: () => {
      setActionError(null);
      refetch();
      // Let the saved page render before the browser's print dialog opens.
      setTimeout(() => window.print(), 100);
    },
    onError: (err) => setActionError(getErrorMessage(err)),
  });
  const refresh = useAsyncAction(() => lettersApi.refreshTranscript(id), {
    onSuccess: () => {
      setActionError(null);
      refetch();
    },
    onError: (err) => setActionError(getErrorMessage(err)),
  });

  if (!data) {
    return <div className="p-10">{error ? <ErrorState error={error} onRetry={refetch} /> : <LoadingSpinner label="Preparing transcript…" />}</div>;
  }

  return (
    // Paper page: pin the light theme so nothing turns white-on-grey in dark mode.
    <div data-theme="light" className="min-h-dvh bg-[#e5e5e5] text-[#111] print:bg-white">
      <style>{`
        @media print {
          @page { size: A4; margin: 0; }
          :root, html, body { background: #fff !important; color-scheme: light !important; margin: 0 !important; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          /* Fill the printable width instead of a fixed 210mm: if the printer reserves a margin, Chrome would
             otherwise shrink the whole sheet to fit (smaller text, table pushed away from the left edge). */
          .tr-sheet { box-shadow: none !important; margin: 0 !important; width: 100% !important; }
        }
      `}</style>
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 bg-[#111] px-4 py-2 text-white print:hidden">
        <div className="flex items-center gap-3 text-sm">
          <Button size="sm" variant="secondary" leftIcon={ChevronLeft} onClick={() => window.close()}>
            Back
          </Button>
          <span>
            {data.frozen ? "Saved from the first print. Later score edits do not change it." : "Not printed yet. The first print saves these rows."}
            {" "}Print with Margins: None and Headers and footers off.
          </span>
        </div>
        <div className="flex items-center gap-2">
          {can("letters.update") && data.can_refresh && data.frozen && (
            <Button size="sm" variant="secondary" leftIcon={RefreshCw} loading={refresh.pending} onClick={() => void refresh.run()}>
              Refresh from record
            </Button>
          )}
          <Button size="sm" variant="secondary" leftIcon={Printer} loading={print.pending} onClick={() => void print.run()}>
            Print
          </Button>
        </div>
      </div>
      {actionError && <p role="alert" className="bg-[#b42318] px-4 py-2 text-sm text-white print:hidden">{actionError}</p>}
      <div className="flex justify-center py-6 print:block print:p-0">
        <Sheet data={data} />
      </div>
    </div>
  );
}

/** The paper itself: ONE table, so columns line up across every year block like the Excel columns. */
function Sheet({ data }: { data: TranscriptData }) {
  const sheet = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);

  // One page only: if the content is taller than the space below the blank top, shrink rows and font a little.
  useLayoutEffect(() => {
    const box = sheet.current;
    const inner = content.current;
    if (!box || !inner) return;
    let k = START_SCALE;
    box.style.setProperty("--k", String(k));
    while (inner.scrollHeight > inner.clientHeight + 1 && k > MIN_SCALE) {
      k = Math.round((k - 0.01) * 100) / 100;
      box.style.setProperty("--k", String(k));
    }
  }, [data]);

  const h = data.header;
  const rows = (no: number): TranscriptRow[] => (no <= data.through ? (data.semesters[String(no)] ?? []) : []);
  // A year prints when it has certified rows or was transferred in; anything else has nothing to show.
  const years = Array.from({ length: Math.ceil(data.through / 2) }, (_, i) => i + 1).filter(
    (y) => (data.transfers ?? {})[String(y)] || rows(y * 2 - 1).length > 0 || rows(y * 2).length > 0,
  );

  return (
    <div ref={sheet} className="tr-sheet">
      <style>{`.tr-sheet { ${PAGE_CSS_VARIABLES} }${SHEET_CSS}`}</style>
      <div ref={content} className="tr-content">
        <table className="tr-table">
          <colgroup>
            {COLUMN_WIDTHS.map((w, i) => (
              <col key={i} style={{ width: `${(w / COLUMN_TOTAL) * 100}%` }} />
            ))}
          </colgroup>
          <tbody>
            <tr className="tr-title-row">
              <td colSpan={COLUMNS}>
                <span className="tr-number">Nº: {data.reference}WU/R.O</span>
                <span className="tr-title">Official Transcript</span>
              </td>
            </tr>

            {/* Details: left = columns 1-2, middle = 3-7, right = 8-12. The right block is one cell spanning the 5 rows,
                so a long major wraps inside it and pushes Academic Year down without touching anything else. */}
            <tr className="tr-detail">
              <td colSpan={2}>Name: <b>{(h.given_name ?? "").toUpperCase()}</b></td>
              <td colSpan={MIDDLE}>ID: <b>{h.student_code}</b></td>
              <td colSpan={HALF - 1} rowSpan={5} className="tr-right">
                <div>Degree: <b>{h.degree}</b></div>
                <div>Major: <b>{keepLastWordsTogether(h.major)}</b></div>
                <div>Academic Year: <b>{h.academic_year}</b></div>
              </td>
            </tr>
            <tr className="tr-detail">
              <td colSpan={2}>Surname: <b>{(h.surname ?? "").toUpperCase()}</b></td>
              <td colSpan={MIDDLE}>Sex: <b>{sexLabel(h.sex)}</b></td>
            </tr>
            <tr className="tr-detail">
              <td colSpan={2}>Date of Birth: <b>{longDate(h.date_of_birth)}</b></td>
              <td colSpan={MIDDLE}>Nationality: <b>{h.nationality}</b></td>
            </tr>
            <tr className="tr-detail">
              <td colSpan={2 + MIDDLE}>Place of Birth: <b>{h.place_of_birth}</b></td>
            </tr>
            <tr className="tr-detail">
              <td colSpan={2 + MIDDLE}>Address: <b>{h.address}</b></td>
            </tr>

            <Bar />

            {years.map((year) => (
              <YearBlock
                key={year}
                year={year}
                left={rows(year * 2 - 1)}
                right={rows(year * 2)}
                transferFrom={(data.transfers ?? {})[String(year)] ?? null}
                rightInProgress={year * 2 > data.through}
              />
            ))}

            <tr className="tr-total">
              <td colSpan={HALF} />
              <td colSpan={HALF}>
                <div><span>TOTAL CREDITS COMPLETED:</span><span>{data.total_credits.toFixed(2)}</span></div>
              </td>
            </tr>
            <tr className="tr-total">
              <td colSpan={HALF} />
              <td colSpan={HALF}>
                <div><span>TOTAL GPA:</span><span>{(data.gpa ?? 0).toFixed(2)}</span></div>
              </td>
            </tr>

            <FooterRow>Phnom Penh, {longDate(data.issue_date)}</FooterRow>
            <FooterRow>{(data.signer_position_name ?? "").toUpperCase()}</FooterRow>
            {/* The hand signature and seal: exactly 3 empty footer rows, like the Excel. */}
            <FooterRow />
            <FooterRow />
            <FooterRow />
            <FooterRow signer>{(data.signer_name ?? "").replace(/\u00a0/g, " ").trim()}</FooterRow>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** A real row with a background (not a border), so two bars can never double up. */
function Bar() {
  return (
    <tr className="tr-bar">
      <td colSpan={COLUMNS} />
    </tr>
  );
}

/**
 * Footer lines, like the Excel: the date and PRESIDENT are centered across the Semester II columns, and the signer
 * name is left-aligned starting at that same center line, so it runs to the right of the middle of PRESIDENT.
 */
function FooterRow({ children, signer }: { children?: React.ReactNode; signer?: boolean }) {
  return (
    <tr className="tr-foot">
      <td colSpan={HALF} />
      <td colSpan={HALF} className={signer ? "tr-signer" : undefined}>{signer ? <div>{children}</div> : children}</td>
    </tr>
  );
}

/** One academic year: header, courses (or the transfer block), then the bar that also separates it from the next year. */
function YearBlock({ year, left, right, transferFrom, rightInProgress }: { year: number; left: TranscriptRow[]; right: TranscriptRow[]; transferFrom: string | null; rightInProgress: boolean }) {
  const count = Math.max(left.length, right.length, 1);
  return (
    <>
      <tr className="tr-head">
        <th className="corner">YEAR {ROMAN[year]}<br />CODE Nº</th>
        <th>SEMESTER I<br />COURSE TITLES</th>
        <th>CR</th>
        {SHOW_SCORE_COLUMNS && <th className="reg">Percent Grade</th>}
        {SHOW_SCORE_COLUMNS && <th className="reg">Grade point</th>}
        <th>GRD</th>
        <th className="corner">CODE Nº</th>
        <th>SEMESTER II<br />COURSE TITLES</th>
        <th>CR</th>
        {SHOW_SCORE_COLUMNS && <th className="reg">Percent Grade</th>}
        {SHOW_SCORE_COLUMNS && <th className="reg">Grade point</th>}
        <th>GRD</th>
      </tr>
      {transferFrom ? (
        <tr className="tr-transfer">
          <td colSpan={COLUMNS}>Transfer from {transferFrom}</td>
        </tr>
      ) : (
        Array.from({ length: count }, (_, i) => (
          <tr key={i} className="tr-course">
            <Cells row={left[i]} />
            {rightInProgress ? (
              i === 0 && (
                <td colSpan={HALF} rowSpan={count} className="tr-progress">
                  In Progress
                </td>
              )
            ) : (
              <Cells row={right[i]} />
            )}
          </tr>
        ))
      )}
      <Bar />
    </>
  );
}

/** CR is a whole number ("3"); Percent Grade and Grade point have 2 decimals. Non-score grades (TR, W, IP) print the letter only. */
function Cells({ row }: { row: TranscriptRow | undefined }) {
  if (!row) return <>{Array.from({ length: HALF }, (_, i) => <td key={i} />)}</>;

  return (
    <>
      <td>{row.code}</td>
      <td>{row.title}</td>
      <td className="mid">{Number(row.credits)}</td>
      {SHOW_SCORE_COLUMNS && <td className="mid">{row.score != null ? Number(row.score).toFixed(2) : ""}</td>}
      {SHOW_SCORE_COLUMNS && <td className="mid">{row.grade_point != null ? Number(row.grade_point).toFixed(2) : ""}</td>}
      <td className="grd">{row.grade}</td>
    </>
  );
}

const SHEET_CSS = `
  .tr-sheet {
    width: var(--page-width); height: var(--page-height); box-sizing: border-box; overflow: hidden;
    padding: var(--margin-top) var(--margin-right) var(--margin-bottom) var(--margin-left);
    background: #fff; color: #000; box-shadow: 0 2px 12px rgba(0,0,0,.3);
    font-family: "Times New Roman", Times, serif;
  }
  .tr-sheet * { font-family: inherit; }
  .tr-content { height: 100%; }
  .tr-table { width: 100%; border-collapse: collapse; border-spacing: 0; table-layout: fixed; font-size: calc(var(--font) * var(--k)); line-height: 1.05; font-weight: normal; }
  .tr-table td, .tr-table th { padding: 0 1.5pt; vertical-align: middle; text-align: left; overflow-wrap: break-word; }
  .tr-table th { font-weight: bold; text-align: center; padding: 0; height: calc(var(--head-h) * var(--k)); }
  .tr-table th.reg { font-weight: normal; }
  /* The year / CODE Nº corner headings line up with the course codes below them, like the Excel. */
  .tr-table th.corner { text-align: left; padding-left: 1.5pt; }
  .tr-table td.mid { text-align: center; }
  /* GRD values start under the left of the GRD heading, like the Excel. */
  .tr-table td.grd { text-align: left; padding-left: calc(4pt * var(--k)); }

  .tr-title-row td { position: relative; text-align: center; height: calc(var(--title-h) * var(--k)); }
  .tr-title { font-size: calc(var(--title-font) * var(--k)); font-weight: bold; }
  .tr-number { position: absolute; white-space: nowrap; left: 11.5%; top: calc(50% - 3.5mm); transform: translate(-50%, -50%); font-size: calc(var(--ref-font) * var(--k) + 1.5pt); }
  .tr-detail td { height: calc(var(--detail-h) * var(--k)); }
  .tr-table td.tr-right { vertical-align: top; padding: 0 1.5pt 0 14mm; }
  .tr-right div { min-height: calc(var(--detail-h) * var(--k)); line-height: calc(var(--detail-h) * var(--k)); }

  .tr-bar td { height: var(--bar-h); padding: 0; line-height: 0; font-size: 0; background: var(--bar-color); }
  .tr-course td { height: calc(var(--row-h) * var(--k)); }
  .tr-table td.tr-progress { text-align: center; }
  .tr-table tr.tr-transfer td { height: calc(var(--row-h) * ${COURSE_ROWS_OF_TRANSFER} * var(--k)); text-align: center; font-weight: bold; }

  .tr-total td { height: calc(var(--total-h) * var(--k)); font-weight: bold; padding-top: 1mm }
  .tr-total td div { display: flex; justify-content: space-between; padding-right: 2.5%; }
  .tr-foot td { height: calc(var(--foot-h) * var(--k)); text-align: center; font-weight: bold; }
  .tr-table td.tr-signer { text-align: left; }
  /* padding-top = extra space between PRESIDENT (and the signature area) and the signer name. */
  .tr-signer div { padding-left: 50%; padding-top: 5mm; white-space: nowrap; }
`;
