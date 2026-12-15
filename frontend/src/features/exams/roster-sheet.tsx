import type { Roster, RosterDay } from "./api";

const HEADERS = [
  "ល.រ",
  "ឈ្មោះវិញ្ញាសា",
  "ឈ្មោះសាស្ត្រាចារ្យ",
  "លេខបន្ទប់",
  "ម៉ោងប្រឡង",
  "ចំនួនសន្លឹកកិច្ចការ",
  "អត្តលេខ\nសាស្ត្រាចារ្យ",
  "ហត្ថលេខាទទួល",
  "កាលបរិច្ឆេទទទួល",
  "ហត្ថលេខាប្រគល់",
  "កាលបរិច្ឆេទប្រគល់",
  "ចំនួនកិច្ចការប្រឡងទទួលបាន",
  "ផ្សេងៗ",
];

const KHMER_DIGITS = "០១២៣៤៥៦៧៨៩";
export const khmerDigits = (n: number | string) => String(n).replace(/\d/g, (d) => KHMER_DIGITS[Number(d)]);

/** Written out: many browsers have no Khmer date data and would print English names. */
export const KHMER_MONTHS = ["មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា", "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ"];

const moul = "font-[family-name:var(--font-moul)] font-normal leading-[1.9]";
/** Blank date line every signer except the preparer fills in by hand. */
const BLANK_DATE = "ថ្ងៃ          ទី          ខែ          ឆ្នាំ២០";
/** Index of the preparer's block (the last of four), matching ExamReports::PREPARER_SIGNER. */
const PREPARER = 3;

/**
 * One A4 landscape page of the Roster of Examination Graders, laid out like the registrar's sample.
 * Always black on white (it is paper), in both themes. Columns 8–13 stay blank for handwriting.
 * A room where every student was absent (sheets = 0) is shaded light red.
 */
export function RosterSheet({ roster, day }: { roster: Roster; day: RosterDay }) {
  // A block with nothing typed in is left off the page. The preparer (last block) gets the printed dates,
  // the others a blank date line; the "received by" block has the longest office name, so it gets more room.
  const blocks = roster.signers
    .map((signer, i) => ({ signer, dateLine: i !== PREPARER, wide: i === 1 }))
    .filter(({ signer }) => (signer.heading + signer.position + signer.name).trim() !== "");
  return (
    <div className="roster-sheet mx-auto box-border flex w-[1123px] flex-col gap-2.5 bg-white px-8 py-7 text-[#111] print:w-auto print:p-0">
      <div className="flex items-start justify-between">
        <div className="flex w-44 flex-col items-center gap-1 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo_wu.webp" alt="" className="h-[72px] w-auto" onError={(e) => (e.currentTarget.style.display = "none")} />
        </div>
        <div className="flex w-64 flex-col items-center text-center">
          <span className={`${moul} text-[15px]`}>ព្រះរាជាណាចក្រកម្ពុជា</span>
          <span className={`${moul} text-[14px]`}>ជាតិ សាសនា ព្រះមហាក្សត្រ</span>
        </div>
      </div>
      <div className="-mt-3 flex flex-col items-center gap-0.5 text-center">
        <span className={`${moul} text-[16px]`}>{roster.title}</span>
        {roster.term_title && <span className={`${moul} text-[15px]`}>{roster.term_title}</span>}
        <span className={`${moul} text-[14px]`}>{day.lunar_text}</span>
        <span className={`${moul} text-[14px]`}>{day.solar_text}</span>
      </div>
      <table className="w-full table-fixed border-collapse text-[11px]">
        <colgroup>
          <col className="w-[34px]" />
          <col className="w-[150px]" />
          <col className="w-[110px]" />
          <col className="w-[56px]" />
          <col className="w-[82px]" />
          <col className="w-[66px]" />
          <col className="w-[72px]" />
          <col className="w-[76px]" />
          <col className="w-[72px]" />
          <col className="w-[76px]" />
          <col className="w-[72px]" />
          <col className="w-[84px]" />
          <col />
        </colgroup>
        <thead>
          <tr>
            {HEADERS.map((h) => (
              <th key={h} className="whitespace-pre-line border border-[#333] bg-[#8fd0ee] px-1 py-1.5 text-center align-middle text-[10.5px] font-bold leading-snug">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {day.rows.map((r) => (
            <tr key={r.section_id} className={r.sheets === 0 ? "bg-[#ffc7ce]" : undefined}>
              <td className="border border-[#333] px-1 py-1.5 text-center">{khmerDigits(r.no)}</td>
              <td className="border border-[#333] px-1.5 py-1.5">{r.subject}</td>
              <td className="border border-[#333] px-1.5 py-1.5">{r.lecturer ?? ""}</td>
              <td className="border border-[#333] px-1 py-1.5 text-center">{r.room}</td>
              <td className="border border-[#333] px-1 py-1.5 text-center whitespace-nowrap">{r.time}</td>
              <td className="border border-[#333] px-1 py-1.5 text-center font-semibold">{r.sheets ?? ""}</td>
              <td className="border border-[#333] px-1 py-1.5 text-center">{r.lecturer_code ?? ""}</td>
              {Array.from({ length: 6 }, (_, i) => (
                <td key={i} className="border border-[#333]" />
              ))}
            </tr>
          ))}
          {day.rows.length === 0 && (
            <tr>
              <td colSpan={13} className="border border-[#333] py-4 text-center text-[#555]">
                No exams scheduled on this day.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {/* Footer: the filled-in signature blocks; the date lines on the right belong to the preparer. */}
      <footer className="mt-1 break-inside-avoid text-[12px]">
        <div className="text-right">
          <p>{day.lunar_text}</p>
          <p>{day.solar_text}</p>
        </div>
        <div className="mt-1 grid gap-4 text-center" style={{ gridTemplateColumns: blocks.map((b) => (b.wide ? "1.3fr" : "1fr")).join(" ") }}>
          {blocks.map((b, i) => (
            <SignBlock key={i} signer={b.signer} dateLine={b.dateLine} />
          ))}
        </div>
      </footer>
    </div>
  );
}

function SignBlock({ signer, dateLine }: { signer?: Roster["signers"][number]; dateLine?: boolean }) {
  return (
    <div className="flex flex-col items-center">
      <p className={`${moul} text-[12px]`}>{signer?.heading || " "}</p>
      <p className={`${moul} text-[12px]`}>{signer?.position || " "}</p>
      <p className="whitespace-pre font-semibold">{dateLine ? BLANK_DATE : " "}</p>
      <div className="h-16" />
      <p className={`${moul} text-[12px]`}>{signer?.name || " "}</p>
    </div>
  );
}
