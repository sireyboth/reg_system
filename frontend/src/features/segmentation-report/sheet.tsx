import { cn } from "@/lib/cn";
import type { Segmentation, SegmentationPage, SegmentRow } from "./api";

export const SEGMENTATION_WIDTH = 794;

const moul = "font-[family-name:var(--font-moul)]";
const nf = new Intl.NumberFormat("en-US");
const cell = "border border-[#93acd6] px-2 py-[1px] leading-5";
const head = "border border-[#93acd6] bg-[#dbe7fb] px-2 py-1 font-bold";

const share = (n: number, total: number) => (total > 0 ? `${((n / total) * 100).toFixed(1)}%` : "—");

/** One campus (or all campuses): the provinces, then the high schools. */
export function SegmentationSheet({ data, page }: { data: Segmentation; page: SegmentationPage }) {
  const date = new Date(data.reported_at).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });

  return (
    <div className="box-border bg-white px-8 py-7 text-[12px] text-[#111]" style={{ width: SEGMENTATION_WIDTH }}>
      <header className="border-b-2 border-[#1e4fa3] pb-3">
        <div className="flex items-start justify-between">
          <div className="flex flex-col items-center text-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- static logo, also used when printing */}
            <img src="/logo_wu.webp" alt="" className="h-[64px] w-auto" />
            <p className={`${moul} mt-1 text-[11px] leading-[1.9]`}>សាកលវិទ្យាល័យវេស្ទើន</p>
            <p className="text-[10px] font-semibold uppercase tracking-wide">Western University</p>
          </div>
          <div className={`${moul} text-center text-[13px] leading-[1.9]`}>
            <p>ព្រះរាជាណាចក្រកម្ពុជា</p>
            <p>ជាតិ សាសនា ព្រះមហាក្សត្រ</p>
          </div>
        </div>
        <div className="mt-3 text-center">
          <h2 className="text-[19px] font-bold tracking-wide text-[#1e4fa3]">SEGMENTATION REPORT</h2>
          <p className="text-[13px] font-semibold">
            {data.batch_label} · {page.campus_label}
          </p>
          <p className="text-[12px] text-[#444]">
            {nf.format(page.total)} students · {nf.format(page.female)} female · exported {date}
          </p>
        </div>
      </header>

      {page.batches.length > 0 && (
        <p className="mt-3 text-center">
          {page.batches.map((b) => (
            <span key={b.label} className="mx-2 inline-block">
              <b>{b.label}</b>: {nf.format(b.total)} ({nf.format(b.female)} female)
            </span>
          ))}
        </p>
      )}

      <Table title="1. Students by province of birth" name="Province / City · រាជធានី ខេត្ត" rows={page.provinces} page={page} />
      <Table
        title={`2. Students by high school (${nf.format(page.school_count)} schools)`}
        name="High school · វិទ្យាល័យ"
        rows={page.schools}
        page={page}
        closing={<Signing date={date} />}
      />

    </div>
  );
}

/** `closing` ends the report: it prints on the same page as the table's last rows, never on a page of its own. */
function Table({ title, name, rows, page, closing }: { title: string; name: string; rows: SegmentRow[]; page: SegmentationPage; closing?: React.ReactNode }) {
  const split = closing ? Math.max(0, rows.length - 3) : rows.length;
  const line = (row: SegmentRow, i: number) => (
    <tr key={row.label} className={cn(row.total === 0 && "text-[#999]")}>
      <td className={cn(cell, "text-center text-[#666]")}>{i + 1}</td>
      <td className={cn(cell, "font-semibold")}>
        {row.label}
        {row.label_kh && <span className="ml-2 font-normal text-[#555]">{row.label_kh}</span>}
      </td>
      <td className={cn(cell, "text-center font-bold")}>{nf.format(row.total)}</td>
      <td className={cn(cell, "text-center")}>{nf.format(row.female)}</td>
      <td className={cn(cell, "text-center text-[#555]")}>{share(row.total, page.total)}</td>
    </tr>
  );

  return (
    <section className="mt-4">
      <h3 className="mb-1.5 border-l-4 border-[#1e4fa3] pl-2 text-[13px] font-bold">{title}</h3>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={cn(head, "w-10")}>No</th>
            <th className={cn(head, "text-left")}>{name}</th>
            <th className={cn(head, "w-20")}>Total</th>
            <th className={cn(head, "w-20")}>Female</th>
            <th className={cn(head, "w-16")}>%</th>
          </tr>
        </thead>
        <tbody>{rows.slice(0, split).map(line)}</tbody>
        <tbody className="keep">
          {rows.slice(split).map((row, i) => line(row, split + i))}
          <tr className="bg-[#dbe7fb] font-bold">
            <td colSpan={2} className={cell}>
              TOTAL · សរុបរួម
            </td>
            <td className={cn(cell, "text-center")}>{nf.format(page.total)}</td>
            <td className={cn(cell, "text-center")}>{nf.format(page.female)}</td>
            <td className={cn(cell, "text-center")}>{share(page.total, page.total)}</td>
          </tr>
          {closing && (
            <tr>
              <td colSpan={5}>{closing}</td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}

/** No office stamp is drawn: a space is left to sign and stamp, as on the other reports. */
function Signing({ date }: { date: string }) {
  return (
    <div className="mt-6 ml-auto w-72 text-center text-[12px]">
      <p>Phnom Penh, Date: {date}</p>
      <p className="mt-1 text-[13px] font-bold">Registrar&apos;s Office</p>
      <div className="h-24" />
      <p className="border-t border-[#555] pt-1 text-[#555]">Signature and stamp</p>
    </div>
  );
}
