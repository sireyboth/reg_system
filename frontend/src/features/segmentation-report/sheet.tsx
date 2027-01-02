import { cn } from "@/lib/cn";
import type { Segmentation, SegmentationPage, SegmentRow } from "./api";

export const SEGMENTATION_WIDTH = 794;

const moul = "font-[family-name:var(--font-moul)]";
const nf = new Intl.NumberFormat("en-US");
const cell = "border border-[#93acd6] px-2 py-[1px] leading-5";
const head = "border border-[#93acd6] bg-[#dbe7fb] px-2 py-1 font-bold";

// Nobody is a dash, not a 0.
const figure = (n: number) => (n > 0 ? nf.format(n) : "–");
const share = (n: number, total: number) => (n > 0 && total > 0 ? `${((n / total) * 100).toFixed(1)}%` : "–");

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
              <b>{b.label}</b>: {figure(b.total)} ({figure(b.female)} female)
            </span>
          ))}
        </p>
      )}

      <ProvinceTable page={page} />
      <SchoolTable page={page} closing={<Signing date={date} />} />
    </div>
  );
}

function Section({ title, name, children }: { title: string; name: string; children: React.ReactNode }) {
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
        {children}
      </table>
    </section>
  );
}

/** One province or school; `of` is what its percentage is a share of. */
function Line({ no, row, of }: { no: number; row: SegmentRow; of: number }) {
  return (
    <tr className={cn(row.total === 0 && "text-[#999]")}>
      <td className={cn(cell, "text-center text-[#666]")}>{no}</td>
      <td className={cn(cell, "font-semibold")}>
        {row.label}
        {row.label_kh && <span className="ml-2 font-normal text-[#555]">{row.label_kh}</span>}
      </td>
      <td className={cn(cell, "text-center font-bold")}>{figure(row.total)}</td>
      <td className={cn(cell, "text-center")}>{figure(row.female)}</td>
      <td className={cn(cell, "text-center text-[#555]")}>{share(row.total, of)}</td>
    </tr>
  );
}

function Total({ page }: { page: SegmentationPage }) {
  return (
    <tr className="bg-[#dbe7fb] font-bold">
      <td colSpan={2} className={cell}>
        TOTAL · សរុបរួម
      </td>
      <td className={cn(cell, "text-center")}>{nf.format(page.total)}</td>
      <td className={cn(cell, "text-center")}>{figure(page.female)}</td>
      <td className={cn(cell, "text-center")}>{share(page.total, page.total)}</td>
    </tr>
  );
}

function ProvinceTable({ page }: { page: SegmentationPage }) {
  return (
    <Section title="1. Students by province" name="Province / City · រាជធានី ខេត្ត">
      <tbody>
        {page.provinces.map((row, i) => (
          <Line key={row.label} no={i + 1} row={row} of={page.total} />
        ))}
        <Total page={page} />
      </tbody>
    </Section>
  );
}

/**
 * The high schools under their province. Rows are printed in blocks that never break across pages: a province's
 * name stays with its first schools, and the last rows stay with `closing`, so neither is left alone.
 */
function SchoolTable({ page, closing }: { page: SegmentationPage; closing: React.ReactNode }) {
  const lines = page.school_groups.flatMap((group) => [
    {
      key: group.label,
      stays: false,
      node: (
        <tr key={group.label} className="bg-[#eef4fd] font-bold text-[#1e4fa3]">
          <td colSpan={2} className={cn(cell, "text-[13px]")}>
            {group.label}
            {group.label_kh && <span className="ml-2">{group.label_kh}</span>}
          </td>
          <td className={cn(cell, "text-center text-[13px]")}>{nf.format(group.total)}</td>
          <td className={cn(cell, "text-center")}>{figure(group.female)}</td>
          <td className={cn(cell, "text-center")}>{share(group.total, page.total)}</td>
        </tr>
      ),
    },
    ...group.schools.map((row, i) => ({
      key: `${group.label} ${row.label}`,
      stays: i < 3,
      node: <Line key={`${group.label} ${row.label}`} no={i + 1} row={row} of={group.total} />,
    })),
  ]);

  const blocks: (typeof lines)[] = [];
  lines.forEach((line, i) => {
    if (blocks.length > 0 && (line.stays || i >= lines.length - 2)) blocks[blocks.length - 1].push(line);
    else blocks.push([line]);
  });

  return (
    <Section title={`2. High schools by province (${nf.format(page.school_count)} schools)`} name="High school · វិទ្យាល័យ">
      {blocks.map((block, i) => (
        <tbody key={block[0].key} className="keep">
          {block.map((line) => line.node)}
          {i === blocks.length - 1 && (
            <>
              <Total page={page} />
              <tr>
                <td colSpan={5}>{closing}</td>
              </tr>
            </>
          )}
        </tbody>
      ))}
    </Section>
  );
}

/** No office stamp is drawn: a space is left to sign and stamp, as on the other reports. */
function Signing({ date }: { date: string }) {
  return (
    <div className="mt-6 ml-auto w-72 text-center text-[12px]">
      <p>Phnom Penh, Date: {date}</p>
      <p className={`${moul} mt-1 text-[13px] leading-[1.9]`}>ការិយាល័យសិក្សា</p>
      <p className="text-[12px] font-bold">Registrar&apos;s Office</p>
      <div className="h-24" />
      <p className="border-t border-[#555] pt-1 text-[#555]">Signature and stamp</p>
    </div>
  );
}
