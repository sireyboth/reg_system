import { cn } from "@/lib/cn";
import type { Counts, Daily } from "./api";
import { monthName, shortDate } from "./format";

const number = (value: number) => value.toLocaleString("en-US");

type Group = {
  title: string;
  /** The categories of the group, as count key and label. */
  kinds: [string, string][];
  accent: string;
  strong: string;
};

/**
 * The day at a glance, as on the Year 1 board: big figures for all campuses and each campus, with the
 * students coming and the students dropping kept apart. A past month shows the month's totals.
 */
export function DailyBoard({ data }: { data: Daily }) {
  const isThisMonth = data.month === data.today.slice(0, 7);
  const groups: Group[] = [
    { title: "New and coming in", kinds: [["new", "New"], ...Object.entries(data.in)], accent: "#23824a", strong: "#7ee2a8" },
    { title: "Drop", kinds: Object.entries(data.out), accent: "#b42318", strong: "#ff9d94" },
  ];
  const sum = (counts: Counts, group: Group) => group.kinds.reduce((total, [key]) => total + (counts[key] ?? 0), 0);
  const everyCampus = (period: "today" | "month") =>
    data.campus_cards.reduce<Counts>((all, campus) => {
      for (const [key, value] of Object.entries(campus[period])) all[key] = (all[key] ?? 0) + value;
      return all;
    }, {});
  const cards = [
    { key: "all", label: "All campuses", all: true, today: everyCampus("today"), month: everyCampus("month") },
    ...data.campus_cards.map((c) => ({ key: String(c.id), label: c.label, all: false, today: c.today, month: c.month })),
  ];

  if (data.campus_cards.length === 0) return null;

  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => (
        <section key={group.title}>
          <h2 className="mb-2 flex flex-wrap items-baseline gap-x-2 border-b-2 pb-1 text-base font-bold" style={{ borderColor: group.accent }}>
            <span style={{ color: group.accent }}>{group.title}</span>
            <span className="text-sm font-semibold text-fg-muted">{isThisMonth ? `Today, ${shortDate(data.today)}` : monthName(data.month)}</span>
          </h2>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(170px,1fr))] sm:gap-3">
            {cards.map((card) => {
              const shown = isThisMonth ? card.today : card.month;
              const big = sum(shown, group);
              return (
                <li
                  key={card.key}
                  className={cn("flex flex-col rounded-xl border p-3 text-center", card.all ? "col-span-2 border-[#17365f] bg-[#17365f] text-white sm:col-span-1" : "border-border bg-surface")}
                  style={card.all ? undefined : { borderTop: `6px solid ${group.accent}` }}
                >
                  <h3 className={cn("flex min-h-10 items-center justify-center font-bold leading-tight", card.all && "text-white")}>{card.label}</h3>
                  <p className="text-[56px] font-bold leading-none tabular-nums" style={{ color: big ? (card.all ? group.strong : group.accent) : card.all ? "#8fa3c4" : "#aab1c2" }}>
                    {number(big)}
                  </p>
                  <dl className={cn("mt-2 flex flex-col gap-0.5 border-t pt-2 text-[13px]", card.all ? "border-white/25" : "border-border")}>
                    {group.kinds.map(([key, label]) => (
                      <div key={key} className="flex items-baseline justify-between gap-2 text-left">
                        <dt className={card.all ? "text-white/85" : "text-fg-muted"}>{label}</dt>
                        <dd className="text-base font-bold tabular-nums">{number(shown[key] ?? 0)}</dd>
                      </div>
                    ))}
                  </dl>
                  {isThisMonth && (
                    <p className={cn("mt-auto border-t pt-2 text-[13px]", card.all ? "border-white/25" : "border-border")}>
                      This month <b className="text-lg tabular-nums">{number(sum(card.month, group))}</b>
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
