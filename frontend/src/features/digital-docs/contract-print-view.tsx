"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Printer } from "@/components/icons";
import { Button, ErrorState, LoadingSpinner } from "@/components/ui";
import { KHMER_MONTHS, khmerDigits } from "@/features/exams/roster-sheet";
import { useRequest } from "@/hooks/use-request";
import { contractsApi, type StudentContract } from "./contracts-api";

const moul = "font-[family-name:var(--font-moul)] font-normal leading-[1.9]";
const GENDER_KM: Record<string, string> = { M: "ប្រុស", F: "ស្រី" };

/** "18 ធ្នូ 2006" in Khmer digits. Written out: many browsers have no Khmer date names. */
function khmerDate(iso: string | null): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return khmerDigits(`${d} ${KHMER_MONTHS[m - 1]} ${y}`);
}

/** "17-12-2026" for the approval stamp. */
function stampDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}-${m}-${y}`;
}

/**
 * Print page of one student contract (កិច្ចសន្យានិស្សិត): one A4 sheet, black on white, for the
 * student to sign. Use the print dialog's "Save as PDF" for a PDF.
 */
export function ContractPrintView({ id }: { id: number }) {
  const router = useRouter();
  const { data, error, refetch } = useRequest((signal) => contractsApi.get(id, signal), id);

  useEffect(() => {
    if (data) document.title = `${data.reference} · ${data.student.name_en}`;
  }, [data]);

  return (
    // Paper page: pin the light theme so its buttons don't pick up dark-mode colours.
    <div data-theme="light" className="min-h-dvh bg-[#e5e5e5] text-[#111] print:min-h-0 print:bg-white">
      <style>{`@media print { @page { size: A4 portrait; margin: 0; } :root, html, body { background: #fff !important; color-scheme: light !important; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .print-page { box-shadow: none !important; margin: 0 !important; } }`}</style>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-[#111] px-4 py-2 text-white print:hidden">
        <Button size="sm" variant="ghost" leftIcon={ArrowLeft} className="text-white hover:bg-white/10" onClick={() => router.push("/digital-docs/contracts")}>
          Contracts
        </Button>
        <span className="hidden text-sm sm:inline">Use the print dialog&apos;s &ldquo;Save as PDF&rdquo; to get a PDF.</span>
        <Button size="sm" variant="secondary" leftIcon={Printer} onClick={() => window.print()} disabled={!data}>
          Print / PDF
        </Button>
      </div>
      {data ? (
        <div className="flex justify-center py-6 print:block print:p-0">
          <ContractPaper contract={data} />
        </div>
      ) : (
        <div className="p-10">{error ? <ErrorState error={error} onRetry={refetch} /> : <LoadingSpinner label="Preparing the contract…" />}</div>
      )}
    </div>
  );
}

/** The contract sheet itself, laid out like the registrar's paper form. */
export function ContractPaper({ contract }: { contract: StudentContract }) {
  const s = contract.student;
  const campus = s.campus ? (s.campus.name_kh ? `${s.campus.name_kh} (${s.campus.name_en})` : s.campus.name_en) : "";
  const year = contract.academic_year ? khmerDigits(contract.academic_year.code || contract.academic_year.name_en) : "";
  const [cy, cm, cd] = contract.contract_date.split("-").map(Number);

  return (
    <article className="print-page flex min-h-[297mm] w-[210mm] flex-col bg-white px-[16mm] pt-[11mm] pb-[10mm] text-[14.5px] leading-[2.05] text-[#111] shadow-lg print:min-h-0">
      <header>
        <div className={`${moul} text-center text-[17px] leading-[1.75]`}>
          <p>ព្រះរាជាណាចក្រកម្ពុជា</p>
          <p>ជាតិ សាសនា ព្រះមហាក្សត្រ</p>
        </div>
        <div className="-mt-1 flex w-[44mm] flex-col items-center text-center">
          {/* The logo file has the Khmer name above the shield: show the shield only, the name goes below as on the paper form. */}
          <div className="h-[17mm] overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo_wu.webp" alt="" className="-mt-[2.9mm] h-[20.5mm] w-auto" />
          </div>
          <p className={`${moul} mt-1 text-[12px] leading-[1.6]`}>សាកលវិទ្យាល័យវេស្ទើន</p>
          <p className="text-[10px] leading-tight font-bold tracking-wide">WESTERN UNIVERSITY</p>
        </div>
        <h1 className={`${moul} mt-3 text-center text-[24px]`}>កិច្ចសន្យានិស្សិត</h1>
      </header>

      <p className="mt-3 text-justify">
        ខ្ញុំបាទ /នាងខ្ញុំ ឈ្មោះ <Value>{s.name_kh}</Value> អក្សរឡាតាំង <Value>{s.name_en.toUpperCase()}</Value> ភេទ <Value>{s.gender ? GENDER_KM[s.gender] : ""}</Value> អត្តលេខ{" "}
        <Value>{s.student_code}</Value> ថ្ងៃ ខែ ឆ្នាំកំណើត <Value>{khmerDate(s.date_of_birth)}</Value> ជានិស្សិតផ្នែក <Value>{s.major?.name_en}</Value> ជំនាន់ទី{" "}
        <Value>{s.batch?.code || s.batch?.name_en}</Value> វេនសិក្សា <Value>{s.shift?.name_kh || s.shift?.name_en}</Value> ឆ្នាំទី <Value>{khmerDigits(contract.year_level)}</Value> ឆមាស{" "}
        <Value>{khmerDigits(contract.semester)}</Value> ក្នុងឆ្នាំសិក្សា <Value>{year}</Value> នៅសាកលវិទ្យាល័យវេស្ទើន សាខា <Value>{campus}</Value>។ លេខទូរស័ព្ទ <Value>{contract.phone}</Value>
      </p>

      <Statement title="ខ្ញុំបាទ /នាងខ្ញុំ ទទួលស្គាល់ថា៖">{contract.acknowledgement}</Statement>
      <Statement title="ខ្ញុំបាទ /នាងខ្ញុំ សន្យា និងយល់ព្រម ៖">{contract.promise}</Statement>

      <div className="mt-3 text-justify [&>p]:indent-[10mm]">
        <p>ក្នុងករណីខ្ញុំបាទ /នាងខ្ញុំ មិនបានគោរពតាមកិច្ចសន្យាខាងលើនេះខ្ញុំបាទ /នាងខ្ញុំនឹង ទទួលយល់ព្រមរាល់សេចក្តីសំរេចចិត្តរបស់គណៈគ្រប់គ្រងសាកលវិទ្យាល័យវេស្ទើនដោយមិនមានការតវ៉ា។</p>
        <p>អាស្រ័យហេតុដូចបានជំរាបជូនខាងលើនេះ សូមលោកប្រធានការិយាល័យសិក្សាមេត្តាជួយសម្របសម្រួលករណីរបស់ខ្ញុំបាទ /នាងខ្ញុំ ។</p>
        <p>សូមលោកប្រធានការិយាល័យសិក្សាមេត្តាទទួលនូវការគោរពអំពីខ្ញុំ។</p>
      </div>

      {contract.attachment && (
        <p className="mt-3 rounded-md border border-dashed border-[#9aa4b5] bg-[#f6f8fb] px-4 py-1 text-[13.5px] leading-[1.9]">
          <span className="font-bold text-[#1f3864]">📎 ឯកសារភ្ជាប់ (Attachment):</span>
          <span className="ml-3 font-medium text-[#333]">តារាងពិន្ទុ (Score Record): {contract.attachment.name}</span>
        </p>
      )}

      <p className="mt-5 pr-[4mm] text-right">
        រាជធានីភ្នំពេញ, ថ្ងៃទី <Value wide>{khmerDigits(cd)}</Value> ខែ <Value wide>{KHMER_MONTHS[cm - 1]}</Value> ឆ្នាំ <Value wide>{khmerDigits(cy)}</Value>
      </p>

      <div className="mt-1 grid grid-cols-2 gap-8 text-center">
        <div className="flex flex-col items-center">
          <p className={`${moul} text-[15px] leading-[1.75]`}>បានឃើញ និង អនុញ្ញាត</p>
          <p className={`${moul} text-[15px] leading-[1.75]`}>ការិយាល័យសិក្សា</p>
          <ApprovalStamp date={stampDate(contract.contract_date)} />
        </div>
        <div className="flex flex-col items-center">
          <p className={`${moul} text-[15px] leading-[1.75]`}>ហត្ថលេខា និង ឈ្មោះនិស្សិត</p>
          <p className="mt-[20mm] text-[15px] font-bold">{s.name_kh || s.name_en}</p>
        </div>
      </div>
    </article>
  );
}

/** Width of the A4 sheet on screen (210 mm at 96 dpi). */
const PAPER_PX = 794;

/**
 * The contract sheet shrunk to fit its box (a drawer), exactly as it prints. Re-measured when the box
 * changes size, e.g. the phone turns.
 */
export function ContractPreview({ contract }: { contract: StudentContract }) {
  const box = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ scale: 0, height: 0 });

  useLayoutEffect(() => {
    const measure = () => {
      if (!box.current || !paper.current) return;
      const scale = Math.min(1, box.current.clientWidth / PAPER_PX);
      setSize({ scale, height: paper.current.offsetHeight * scale });
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, [contract]);

  return (
    <div ref={box} data-theme="light" className="w-full overflow-hidden rounded-lg border border-border bg-white" style={{ height: size.height || undefined }}>
      <div
        ref={paper}
        className="origin-top-left [&>article]:shadow-none"
        style={{ width: PAPER_PX, transform: `scale(${size.scale})`, visibility: size.scale ? "visible" : "hidden" }}
      >
        <ContractPaper contract={contract} />
      </div>
    </div>
  );
}

/**
 * A filled-in value on a dotted write-in line, as on the paper form: the line hugs the value. A blank
 * keeps a short line to write by hand; `wide` keeps the date parts evenly spaced.
 */
function Value({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const empty = children === null || children === undefined || children === "";
  return (
    <span className={`mx-1 inline-block border-b border-dotted border-[#666] px-1 text-center font-bold leading-[1.55] ${empty ? "min-w-[24mm]" : wide ? "min-w-[14mm]" : ""}`}>
      {empty ? "\u00a0" : children}
    </span>
  );
}

function Statement({ title, children }: { title: string; children: string }) {
  return (
    <section className="mt-3">
      <h2 className="font-bold">{title}</h2>
      <p className="border-b border-dotted border-[#aaa] pb-1 text-justify font-medium whitespace-pre-line">{children}</p>
    </section>
  );
}

/** Red office stamp drawn in CSS (no image), so the contract date on it is always right. */
function ApprovalStamp({ date }: { date: string }) {
  return (
    <div className="mt-3 -rotate-2 rounded-lg border-[3px] border-[#c0392b] p-[3px] text-[#c0392b]">
      <div className="rounded-md border border-[#c0392b] px-7 py-2 text-center leading-tight">
        <p className={`${moul} text-[15px] leading-[1.7]`}>បានពិនិត្យ និងអនុញ្ញាត</p>
        <p className="mx-auto mt-0.5 w-full border-t border-[#c0392b] pt-1 text-[11px] font-bold tracking-[0.2em]">VERIFIED &amp; APPROVED</p>
        <p className="mt-1 text-[10.5px] font-semibold">DATE: {date}</p>
      </div>
    </div>
  );
}
