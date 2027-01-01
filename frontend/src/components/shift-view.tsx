import { SegmentedTabs } from "@/features/exams/ui";

/** "all" = every shift with its total, "total" = totals only, anything else = that one shift. */
export type ShiftView = string;

/** The switch the statistics tables share: fewer columns, so the end of a wide table stays on the screen. */
export function ShiftViewTabs({ shifts, value, onChange }: { shifts: { id: string; label: string }[]; value: ShiftView; onChange: (value: ShiftView) => void }) {
  return (
    <div className="max-w-full overflow-x-auto">
      <SegmentedTabs<ShiftView> items={[{ id: "all", label: "By shift" }, { id: "total", label: "Total only" }, ...shifts]} value={value} onChange={onChange} />
    </div>
  );
}
