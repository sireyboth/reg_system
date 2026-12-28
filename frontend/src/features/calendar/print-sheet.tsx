"use client";

import { createPortal } from "react-dom";
import type { ViewProps } from "./month-view";
import { dateText } from "./events";

/** The hard copy: the dates on screen (after the filters) as a plain list by month. Hidden until printing. */
export function PrintSheet({ events, label, what, title }: Omit<ViewProps, "today"> & { title: string }) {
  const months = Map.groupBy(events, (e) => e.date.slice(0, 7));
  return createPortal(
    <div className="calendar-print-sheet hidden text-[11px] text-black print:block">
      <h1 className="mb-2 text-lg font-bold">Western University · Academic Calendar · {title}</h1>
      {[...months].map(([month, list]) => (
        <table key={month} className="mb-3 w-full border-collapse">
          <caption className="break-after-avoid text-left text-sm font-bold">{dateText(`${month}-01`, "en", { month: "long", year: "numeric" })}</caption>
          <tbody>
            {list.map((e) => (
              <tr key={e.id} className="break-inside-avoid">
                <td className="w-28 border border-black/30 px-1">{dateText(e.date, "en", { weekday: "short", day: "numeric", month: "short" })}</td>
                <td className="w-32 border border-black/30 px-1 font-semibold">{label(e)}</td>
                <td className="border border-black/30 px-1">{what(e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>,
    document.body,
  );
}
