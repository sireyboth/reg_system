"use client";

import { useState } from "react";
import { Button, Input, Modal, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api";
import { dailyApi, type Board, type ScheduleDates } from "./api";

/** The figures the office types: the plan, earlier batches where the records are incomplete, and the class dates. */
export function BoardSettingsModal({ board, onClose, onSaved }: { board: Board; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const text = (value: number | null | undefined) => (value === null || value === undefined ? "" : String(value));
  const [targets, setTargets] = useState<Record<string, string>>(() => Object.fromEntries(board.campuses.map((c) => [c.id, text(board.target.values[c.id])])));
  const [previous, setPrevious] = useState<Record<string, Record<string, string>>>(() =>
    Object.fromEntries(board.previous.map((row) => [row.batch_id, Object.fromEntries(board.campuses.map((c) => [c.id, row.typed.includes(c.id) ? text(row.values[c.id]) : ""]))])),
  );
  const shown = (c: Board["campuses"][number]) => c.label;
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(board.campuses.map((c) => [c.id, shown(c)])));
  // Both intakes can be typed even before anybody is in them.
  const intakeLabels = [...new Set(["Intake 1", "Intake 2", ...board.intakes.map((i) => i.label)])].filter((label) => label !== "No intake");
  const [intakes, setIntakes] = useState<Record<string, Record<string, string>>>(() =>
    Object.fromEntries(
      intakeLabels.map((label) => {
        const row = board.intakes.find((i) => i.label === label);
        return [label, Object.fromEntries(board.campuses.map((c) => [c.id, row?.typed?.includes(c.id) ? text(row.values[c.id]) : ""]))];
      }),
    ),
  );
  const [dates, setDates] = useState<ScheduleDates[]>(() => {
    // One line for each campus, and any other line the office added.
    const names = board.campuses.map((c) => c.label);
    const saved = new Map(board.dates.map((d) => [d.label, d]));
    return [...names.map((label) => saved.get(label) ?? { label, first: null, second: null }), ...board.dates.filter((d) => !names.includes(d.label))];
  });

  const numbers = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([key, v]) => [key, v.trim() === "" ? null : Number(v)]));
  const save = useAsyncAction(
    async () => {
      await dailyApi.saveBoard({
        batch_id: board.batch_id!,
        targets: numbers(targets),
        previous: Object.fromEntries(Object.entries(previous).map(([batch, values]) => [batch, numbers(values)])),
        intakes: Object.fromEntries(Object.entries(intakes).map(([label, values]) => [label, numbers(values)])),
        // Only the names that were changed, so the others still follow Academic Setup.
        names: Object.fromEntries(board.campuses.filter((c) => (names[c.id] ?? "") !== shown(c)).map((c) => [c.id, names[c.id] ?? ""])),
        // A campus's date line follows its new name.
        dates: dates
          .map((d) => {
            const campus = board.campuses.find((c) => shown(c) === d.label);
            return campus ? { ...d, label: names[campus.id]?.trim() || d.label } : d;
          })
          .filter((d) => d.label.trim() !== ""),
      });
      onSaved();
    },
    { onError: (err) => toast.error("Could not save", { description: getErrorMessage(err) }) },
  );
  const setDate = (index: number, change: Partial<ScheduleDates>) => setDates((all) => all.map((d, i) => (i === index ? { ...d, ...change } : d)));

  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit the board · ${board.batch_label}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.pending} loadingText="Saving…" onClick={() => void save.run()}>
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <fieldset>
          <legend className="mb-1 text-sm font-semibold">Campus names on the board</legend>
          <p className="mb-2 text-xs text-fg-muted">Empty a box to go back to the usual name.</p>
          <div className="grid grid-cols-2 gap-3">
            {board.campuses.map((c) => (
              <Input key={c.id} id={`n-${c.id}`} label={c.label} value={names[c.id] ?? ""} onChange={(e) => setNames((n) => ({ ...n, [c.id]: e.target.value }))} />
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Plan (target number of students)</legend>
          <div className="grid grid-cols-2 gap-3">
            {board.campuses.map((c) => (
              <Input key={c.id} id={`t-${c.id}`} label={c.label} type="number" min={0} inputMode="numeric" value={targets[c.id] ?? ""} onChange={(e) => setTargets((t) => ({ ...t, [c.id]: e.target.value }))} />
            ))}
          </div>
        </fieldset>
        {intakeLabels.map((label) => (
          <fieldset key={label}>
            <legend className="mb-1 text-sm font-semibold">{label}</legend>
            <p className="mb-2 text-xs text-fg-muted">Leave a box empty to count from the student list.</p>
            <div className="grid grid-cols-2 gap-3">
              {board.campuses.map((c) => (
                <Input
                  key={c.id}
                  id={`i-${label}-${c.id}`}
                  label={c.label}
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder={text(board.intakes.find((i) => i.label === label)?.values[c.id] ?? 0)}
                  value={intakes[label]?.[c.id] ?? ""}
                  onChange={(e) => setIntakes((all) => ({ ...all, [label]: { ...all[label], [c.id]: e.target.value } }))}
                />
              ))}
            </div>
          </fieldset>
        ))}
        {board.previous.map((row) => (
          <fieldset key={row.batch_id}>
            <legend className="mb-1 text-sm font-semibold">{row.label} in Year 1</legend>
            <p className="mb-2 text-xs text-fg-muted">Leave a box empty to count from the student records. The grey number is what is shown now.</p>
            <div className="grid grid-cols-2 gap-3">
              {board.campuses.map((c) => (
                <Input
                  key={c.id}
                  id={`p-${row.batch_id}-${c.id}`}
                  label={c.label}
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder={text(row.values[c.id])}
                  value={previous[row.batch_id]?.[c.id] ?? ""}
                  onChange={(e) => setPrevious((p) => ({ ...p, [row.batch_id]: { ...p[row.batch_id], [c.id]: e.target.value } }))}
                />
              ))}
            </div>
          </fieldset>
        ))}
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-semibold">Class start dates of each campus (clear a name to remove its line)</legend>
          {dates.map((row, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-3">
              <Input id={`d-label-${i}`} label="Campuses" value={row.label} onChange={(e) => setDate(i, { label: e.target.value })} />
              <Input id={`d-first-${i}`} label="Intake 1" type="date" value={row.first ?? ""} onChange={(e) => setDate(i, { first: e.target.value || null })} />
              <Input id={`d-second-${i}`} label="Intake 2" type="date" value={row.second ?? ""} onChange={(e) => setDate(i, { second: e.target.value || null })} />
            </div>
          ))}
          {dates.length < 8 && (
            <Button variant="outline" className="self-start" onClick={() => setDates((d) => [...d, { label: "", first: null, second: null }])}>
              Add a line
            </Button>
          )}
        </fieldset>
      </div>
    </Modal>
  );
}
