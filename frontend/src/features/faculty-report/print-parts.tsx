"use client";

import { Fragment } from "react";
import type { FacultySheet } from "@/features/enrollment-by-year/api";
import { cn } from "@/lib/cn";

/* Shared by the two printed layouts of "Students by Faculty and Major". */

export const nf = new Intl.NumberFormat("en-US");

export type Row = FacultySheet["history"][number] | FacultySheet["now"][number];
export type Figure = [number, number];

/** [students, female] of the rows that pass. */
export function sum(rows: Row[], match: (r: Row) => boolean): Figure {
  const total: Figure = [0, 0];
  for (const r of rows) {
    if (!match(r)) continue;
    total[0] += r.n;
    total[1] += r.female;
  }
  return total;
}

/** Dropped ÷ everyone who started that year, as on the registrar's sheet. */
export const percent = (dropped: number, started: number) => (started > 0 ? `${Math.round((dropped / started) * 1000) / 10}%` : "—");

export const cell = "border border-[#93acd6] px-1.5 py-[2px] text-center leading-4 whitespace-nowrap";
export const head = "border border-[#93acd6] bg-[#dbe7fb] px-1.5 py-1 text-center font-bold";
export const band = "border border-[#93acd6] bg-[#1e4fa3] px-1.5 py-1 text-center font-bold text-white";

/** A figure with its female students beside it; zero is left as a faint dash. */
export function Num({ value, red, strong, className }: { value: Figure; red?: boolean; strong?: boolean; className?: string }) {
  return (
    <td className={cn(cell, strong && "bg-[#eef4fd] font-bold", className)}>
      {value[0] === 0 ? (
        <span className="text-[#aaa]">–</span>
      ) : (
        <>
          <span className={cn("text-[13px] font-semibold", red && "text-[#c00000]")}>{nf.format(value[0])}</span>
          {value[1] > 0 && <span className="ml-1 text-[10px] text-[#666]">♀{nf.format(value[1])}</span>}
        </>
      )}
    </td>
  );
}

/** The majors that have a figure, under their faculty, numbered through. */
export type Names = Pick<FacultySheet, "majors" | "faculties">;

export function groups(data: Names, rows: { major_id: number }[]) {
  const used = new Set(rows.map((r) => r.major_id));
  const majors = data.majors.filter((m) => used.has(m.id)) as { id: number; label: string; code: string; faculty_id: number | null }[];
  if (used.has(0)) majors.push({ id: 0, label: "No major", code: "—", faculty_id: null });
  const list: { id: number | null; label: string; majors: ((typeof majors)[number] & { no: number })[] }[] = [];
  majors.forEach((m, i) => {
    let group = list.at(-1);
    if (!group || group.id !== m.faculty_id) {
      group = { id: m.faculty_id, label: data.faculties.find((f) => f.id === m.faculty_id)?.label ?? "No faculty", majors: [] };
      list.push(group);
    }
    group.majors.push({ ...m, no: i + 1 });
  });
  return list;
}

export function Letterhead({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className="mb-2 flex items-center gap-3 border-b-2 border-[#1e4fa3] pb-2">
      {/* eslint-disable-next-line @next/next/no-img-element -- static logo, also used when printing */}
      <img src="/logo_wu.webp" alt="" className="h-12 w-auto" />
      <div>
        <p className="font-[family-name:var(--font-moul)] text-[13px] leading-[1.9]">សាកលវិទ្យាល័យវេស្ទើន</p>
        <p className="text-[11px] font-semibold uppercase tracking-wide">Western University</p>
      </div>
      <div className="ml-auto text-right">
        <h2 className="text-[17px] font-bold text-[#1e4fa3]">{title}</h2>
        <p className="text-[12px] text-[#444]">{subtitle}</p>
      </div>
    </header>
  );
}

/** The major rows of a table: number, name (or code only), then the caller's figures. */
export function MajorRows({ data, rows, codeOnly, columns, figures }: { data: Names; rows: { major_id: number }[]; codeOnly: boolean; columns: number; figures: (majorId: number | null) => React.ReactNode }) {
  return (
    <>
      {groups(data, rows).map((group) => (
        <Fragment key={group.id ?? "none"}>
          <tr>
            <td colSpan={columns} className="border border-[#93acd6] bg-[#eef4fd] px-2 py-[2px] text-left text-[11px] font-bold uppercase">
              {group.label}
            </td>
          </tr>
          {group.majors.map((m) => (
            <tr key={m.id}>
              <td className={cn(cell, "text-[#666]")}>{m.no}</td>
              {!codeOnly && <td className={cn(cell, "!whitespace-normal text-left font-semibold")}>{m.label}</td>}
              <td className={cn(cell, "font-bold")}>{m.code}</td>
              {figures(m.id)}
            </tr>
          ))}
        </Fragment>
      ))}
      <tr className="border-t-2 border-[#1e4fa3]">
        <td colSpan={codeOnly ? 2 : 3} className={cn(cell, "bg-[#dbe7fb] text-left font-bold")}>
          TOTAL · សរុបរួម
        </td>
        {figures(null)}
      </tr>
    </>
  );
}

export function MajorHead({ codeOnly, rowSpan }: { codeOnly: boolean; rowSpan: number }) {
  return (
    <>
      <th rowSpan={rowSpan} className={cn(head, "w-8")}>No</th>
      {!codeOnly && <th rowSpan={rowSpan} className={cn(head, "text-left")}>Major · មុខជំនាញ</th>}
      <th rowSpan={rowSpan} className={cn(head, "w-14")}>Code</th>
    </>
  );
}
