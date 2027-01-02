import { Stamp } from "@/features/monthly-statistics/statistics-sheet";
import { cn } from "@/lib/cn";
import type { CountRow, Segmentation, SegmentationPage, SegmentRow } from "./api";

export const SEGMENTATION_WIDTH = 794;

const moul = "font-[family-name:var(--font-moul)]";
const nf = new Intl.NumberFormat("en-US");
const cell = "border border-[#93acd6] px-2 py-[1px] leading-5";
const head = "border border-[#93acd6] bg-[#dbe7fb] px-2 py-1 font-bold";

// Nobody is a dash, not a 0.
const figure = (n: number) => (n > 0 ? nf.format(n) : "–");
const share = (n: number, total: number) => (n > 0 && total > 0 ? `${((n / total) * 100).toFixed(1)}%` : "–");

/** What can be shown and printed on its own. */
export const PARTS = [
  { id: "all", label: "Everything" },
  { id: "province", label: "Province" },
  { id: "grade", label: "Grade & scholarship" },
  { id: "school", label: "High school" },
] as const;

export type Part = (typeof PARTS)[number]["id"];

/** One campus (or all campuses): the provinces, grades and scholarships, then the high schools. */
export function SegmentationSheet({ data, page, part = "all" }: { data: Segmentation; page: SegmentationPage; part?: Part }) {
  const shows = (name: Part) => part === "all" || part === name;
  const date = new Date(data.reported_at).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });

  return (
    <div className="@container box-border w-full bg-white px-3 py-5 text-[12px] text-[#111] sm:px-8 sm:py-7 print:pb-0">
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

      {shows("province") && (
        <>
          <ProvinceChart page={page} />
          <ProvinceTable page={page} />
        </>
      )}
      {shows("grade") && (
        <>
          <CountTable page={page} title="Grade 12 results (A to F)" name="Grade · និន្ទេស" rows={page.grades} />
          <CountTable page={page} title="Scholarship by group" name="Scholarship group" rows={page.scholarship_types} />
          <CountTable page={page} title="Scholarship by % offered" name="% offered" rows={page.scholarship_discounts} />
          <MatrixTable page={page} />
        </>
      )}
      {shows("school") ? <SchoolTable page={page} closing={<Signing date={date} />} /> : <Signing date={date} />}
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

/** For management: the provinces as bars, the most students on top. Other places and "Not recorded" are grey. */
function ProvinceChart({ page }: { page: SegmentationPage }) {
  const ranked = (row: SegmentRow) => row.label !== "Not recorded" && !row.label.startsWith("Other:");
  const provinces = page.provinces.filter(ranked);
  if (provinces.length === 0) return null;

  const longest = Math.max(...page.provinces.map((r) => r.total));
  const highest = provinces[0];
  const lowest = provinces.filter((r) => r.total === provinces[provinces.length - 1].total);

  return (
    <section className="keep mt-4">
      <h3 className="mb-1.5 border-l-4 border-[#1e4fa3] pl-2 text-[13px] font-bold">Where students come from: highest to lowest</h3>
      <p className="mb-2 flex flex-wrap gap-x-5 text-[12px]">
        <span>
          <b className="text-[#15803d]">▲ Highest:</b> {highest.label} {nf.format(highest.total)} ({share(highest.total, page.total)})
        </span>
        <span>
          <b className="text-[#b91c1c]">▼ Lowest:</b> {lowest.map((r) => r.label).join(", ")} {nf.format(lowest[0].total)}
        </span>
      </p>
      <div role="img" aria-label={page.provinces.map((r) => `${r.label} ${r.total}`).join(", ")}>
        {page.provinces.map((row) => (
          <div key={row.label} className="flex h-[19px] items-center gap-2 text-[11px] leading-none">
            <span className="w-32 shrink-0 truncate text-right font-semibold">{row.label}</span>
            <span className="flex flex-1 items-center gap-1.5">
              <span
                className={cn("h-[13px] min-w-[2px] rounded-r-[3px]", ranked(row) ? "bg-[#1e4fa3]" : "bg-[#9ca3af]")}
                // Room is left at the end for the longest bar's figure.
                style={{ width: `${(row.total / longest) * 82}%` }}
              />
              <span className="whitespace-nowrap">
                <b>{nf.format(row.total)}</b> <span className="text-[#666]">{share(row.total, page.total)}</span>
              </span>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function ProvinceTable({ page }: { page: SegmentationPage }) {
  return (
    <Section title="Students by province" name="Province / City · រាជធានី ខេត្ត">
      <tbody>
        {page.provinces.map((row, i) => (
          <Line key={row.label} no={i + 1} row={row} of={page.total} />
        ))}
        <Total page={page} />
      </tbody>
    </Section>
  );
}

/** Students counted by grade or scholarship, with a column for each batch when several are chosen. */
function CountTable({ page, title, name, rows }: { page: SegmentationPage; title: string; name: string; rows: CountRow[] }) {
  return (
    <section className="keep mt-4">
      <h3 className="mb-1.5 border-l-4 border-[#1e4fa3] pl-2 text-[13px] font-bold">{title}</h3>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={cn(head, "text-left")}>{name}</th>
            {page.batches.map((b) => (
              <th key={b.label} className={head}>
                {b.label}
              </th>
            ))}
            <th className={cn(head, "w-20")}>Total</th>
            <th className={cn(head, "w-20")}>Female</th>
            <th className={cn(head, "w-16")}>%</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td className={cn(cell, "font-semibold")}>{row.label}</td>
              {row.per_batch.map((n, i) => (
                <td key={i} className={cn(cell, "text-center")}>
                  {figure(n)}
                </td>
              ))}
              <td className={cn(cell, "text-center font-bold")}>{figure(row.total)}</td>
              <td className={cn(cell, "text-center")}>{figure(row.female)}</td>
              <td className={cn(cell, "text-center text-[#555]")}>{share(row.total, page.total)}</td>
            </tr>
          ))}
          <tr className="bg-[#dbe7fb] font-bold">
            <td className={cell}>TOTAL STUDENTS · និស្សិតសរុប</td>
            {page.batches.map((b) => (
              <td key={b.label} className={cn(cell, "text-center")}>
                {figure(b.total)}
              </td>
            ))}
            <td className={cn(cell, "text-center")}>{nf.format(page.total)}</td>
            <td className={cn(cell, "text-center")}>{figure(page.female)}</td>
            <td className={cn(cell, "text-center")}>{share(page.total, page.total)}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

/** Which group was offered which discount. */
function MatrixTable({ page }: { page: SegmentationPage }) {
  const { columns, rows, totals } = page.scholarship_matrix;
  if (rows.length === 0) return null;
  const narrow = "border border-[#93acd6] px-1 py-[1px] text-center leading-5";

  return (
    <section className="keep mt-4">
      <h3 className="mb-1.5 border-l-4 border-[#1e4fa3] pl-2 text-[13px] font-bold">Scholarship group by % offered</h3>
      <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="bg-[#dbe7fb]">
            <th className={cn(narrow, "text-left")}>Group</th>
            {columns.map((c) => (
              <th key={c} className={narrow}>
                {c}
              </th>
            ))}
            <th className={narrow}>Students</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td className={cn(narrow, "text-left font-semibold")}>{row.label}</td>
              {row.cells.map((n, i) => (
                <td key={columns[i]} className={narrow}>
                  {figure(n)}
                </td>
              ))}
              <td className={cn(narrow, "font-bold")}>{figure(row.total)}</td>
            </tr>
          ))}
          <tr className="bg-[#dbe7fb] font-bold">
            <td className={cn(narrow, "text-left")}>TOTAL</td>
            {totals.map((n, i) => (
              <td key={columns[i]} className={narrow}>
                {figure(n)}
              </td>
            ))}
            <td className={narrow}>{figure(rows.reduce((sum, r) => sum + r.total, 0))}</td>
          </tr>
        </tbody>
      </table>
      </div>
    </section>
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
    <Section title={`High schools by province (${nf.format(page.school_count)} schools)`} name="High school · វិទ្យាល័យ">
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

/** Signed and stamped as on Monthly Statistics: the office's own rectangular stamp. */
function Signing({ date }: { date: string }) {
  return (
    <div className="mt-6 ml-auto flex w-72 flex-col items-center text-center text-[12px]">
      <p>Phnom Penh, Date: {date}</p>
      <p className="text-[13px] font-bold">Registrar&apos;s Office</p>
      <div className="mt-2 flex h-24 w-56 items-center justify-center">
        <Stamp />
      </div>
      <p className="w-56 border-t border-[#555] pt-0.5 text-[10px] text-[#555]">Signature</p>
    </div>
  );
}
