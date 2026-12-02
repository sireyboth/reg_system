import type { Roster, RosterDay } from "./api";

const HEADERS = [
  "ល.រ",
  "ឈ្មោះវិញ្ញាសា",
  "ឈ្មោះសាស្ត្រាចារ្យ",
  "លេខបន្ទប់",
  "ម៉ោងប្រឡង",
  "ចំនួនសន្លឹកកិច្ចការ",
  "អត្តលេខសាស្ត្រាចារ្យ",
  "ហត្ថលេខាទទួល",
  "កាលបរិច្ឆេទទទួល",
  "ហត្ថលេខាប្រគល់",
  "កាលបរិច្ឆេទប្រគល់",
  "ចំនួនកិច្ចការប្រឡងទទួលបាន",
  "ផ្សេងៗ",
];

const KHMER_DIGITS = "០១២៣៤៥៦៧៨៩";
export const khmerDigits = (n: number | string) => String(n).replace(/\d/g, (d) => KHMER_DIGITS[Number(d)]);

/**
 * One A4 landscape page of the Roster of Examination Graders, laid out like the registrar's sample.
 * Always black on white (it is paper), in both themes. Columns 8–13 stay blank for handwriting.
 */
export function RosterSheet({ roster, day }: { roster: Roster; day: RosterDay }) {
  return (
    <div className="roster-sheet mx-auto box-border flex w-[1123px] flex-col gap-2.5 bg-white px-8 py-7 text-[#111]">
      <div className="flex items-start justify-between">
        <div className="flex w-44 flex-col items-center gap-1 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/exam-logo.png" alt="" className="h-[72px] w-auto" onError={(e) => (e.currentTarget.style.display = "none")} />
        </div>
        <div className="flex w-64 flex-col items-center text-center">
          <span className="text-[15px] font-bold">ព្រះរាជាណាចក្រកម្ពុជា</span>
          <span className="text-[14px] font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</span>
          <span aria-hidden="true" className="text-xs tracking-[3px]">-------------</span>
        </div>
      </div>
      <div className="-mt-3 flex flex-col items-center gap-0.5 text-center">
        <span className="text-[16px] font-bold">{roster.title}</span>
        {roster.term_title && <span className="text-[15px] font-bold">{roster.term_title}</span>}
        <span className="text-[14px] font-semibold">{day.lunar_text}</span>
        <span className="text-[14px] font-semibold">{day.solar_text}</span>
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
              <th key={h} className="border border-[#333] bg-[#8fd0ee] px-1 py-1.5 text-center text-[10.5px] font-bold leading-snug">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {day.rows.map((r) => (
            <tr key={r.section_id}>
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
    </div>
  );
}
