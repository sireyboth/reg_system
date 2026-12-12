"use client";

import { useState } from "react";
import { Button, Modal, Tabs, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api";
import { majorDetailApi, type ChartColor, type MajorDetail } from "./api";
import { colorKey, fromColorMap, makePalette, toColorMap } from "./chart-colors";

type Tab = "general" | "majors";

/**
 * Lets an admin pick the chart colours: per shift, per faculty, per major, and per major in one shift
 * (for example Computer Science in the morning chart). Cells without a colour show the default, faded.
 */
export function ColorsModal({ open, onClose, data, onSaved }: { open: boolean; onClose: () => void; data: MajorDetail; onSaved: () => void }) {
  return (
    <Modal open={open} onClose={onClose} size="xl" title="Chart colours" description="Pick the colour of each bar. A major's colour in a shift is used in that shift's chart; empty ones use the shift colour.">
      {/* Remount on every opening, so unsaved picks are dropped. */}
      {open && <Editor data={data} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

function Editor({ data, onClose, onSaved }: { data: MajorDetail; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("general");
  const [colors, setColors] = useState(() => toColorMap(data.colors));
  const palette = makePalette(colors, data.shifts.map((s) => s.id), (data.faculties ?? []).map((f) => f.id));

  const setColor = (type: ChartColor["subject_type"], id: number, shift: number | null, value: string | null) =>
    setColors((prev) => {
      const next = new Map(prev);
      if (value === null) next.delete(colorKey(type, id, shift));
      else next.set(colorKey(type, id, shift), value);
      return next;
    });
  const isSet = (type: ChartColor["subject_type"], id: number, shift: number | null = null) => colors.has(colorKey(type, id, shift));

  const save = useAsyncAction(() => majorDetailApi.saveColors(fromColorMap(colors)), {
    onSuccess: () => {
      toast.success("Chart colours saved");
      onSaved();
    },
    onError: (err) => toast.error("Could not save the colours", { description: getErrorMessage(err) }),
  });

  const usedFaculties = new Set((data.majors ?? []).map((m) => m.faculty_id));

  return (
    <div className="flex flex-col gap-4">
      <Tabs<Tab>
        variant="segmented"
        label="Colour group"
        value={tab}
        onChange={setTab}
        items={[
          { value: "general", label: "Shifts and faculties" },
          { value: "majors", label: "Majors in each shift" },
        ]}
      />

      {tab === "general" ? (
        <div className="grid gap-6 sm:grid-cols-2">
          <section>
            <h3 className="mb-2 text-sm font-semibold">Shifts</h3>
            <ul className="flex flex-col gap-1.5">
              {data.shifts.map((s) => (
                <Swatch key={s.id} label={s.label} color={palette.shift(s.id)} set={isSet("shift", s.id)} onChange={(c) => setColor("shift", s.id, null, c)} />
              ))}
            </ul>
          </section>
          <section>
            <h3 className="mb-2 text-sm font-semibold">Faculties</h3>
            <ul className="flex flex-col gap-1.5">
              {(data.faculties ?? [])
                .filter((f) => usedFaculties.has(f.id))
                .map((f) => (
                  <Swatch key={f.id} label={f.label} color={palette.faculty(f.id)} set={isSet("faculty", f.id)} onChange={(c) => setColor("faculty", f.id, null, c)} />
                ))}
            </ul>
          </section>
        </div>
      ) : (
        <div className="max-h-[55vh] overflow-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface-muted text-xs text-fg-muted">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Major</th>
                <th className="px-2 py-2 font-medium">By major chart</th>
                {data.shifts.map((s) => (
                  <th key={s.id} className="px-2 py-2 font-medium" style={{ color: palette.shift(s.id) }}>
                    {s.label}
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {(data.majors ?? []).map((m) => {
                const anySet = isSet("major", m.id) || data.shifts.some((s) => isSet("major", m.id, s.id));
                return (
                  <tr key={m.id} className="border-t border-border">
                    <td className="px-3 py-1.5">
                      <span className="font-medium">{m.code}</span> <span className="text-xs text-fg-muted">{m.label}</span>
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <ColorInput label={`${m.label}, by major chart`} color={palette.major(m.id)} set={isSet("major", m.id)} onChange={(c) => setColor("major", m.id, null, c)} />
                    </td>
                    {data.shifts.map((s) => (
                      <td key={s.id} className="px-2 py-1.5 text-center">
                        <ColorInput
                          label={`${m.label}, ${s.label}`}
                          color={palette.majorInShift(m.id, s.id)}
                          set={isSet("major", m.id, s.id)}
                          onChange={(c) => setColor("major", m.id, s.id, c)}
                        />
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right">
                      {anySet && (
                        <button
                          type="button"
                          className="text-xs text-fg-muted underline hover:text-fg"
                          onClick={() => {
                            setColor("major", m.id, null, null);
                            data.shifts.forEach((s) => setColor("major", m.id, s.id, null));
                          }}
                        >
                          Reset
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-fg-muted">Faded swatches use the default colour. Click a swatch to choose; right-click (or long-press) a set colour to go back to the default.</p>

      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
        <Button variant="ghost" onClick={() => setColors(new Map())} disabled={save.pending} className="mr-auto">
          Reset all to default
        </Button>
        <Button variant="outline" onClick={onClose} disabled={save.pending}>
          Cancel
        </Button>
        <Button onClick={() => void save.run()} loading={save.pending}>
          Save colours
        </Button>
      </div>
    </div>
  );
}

function Swatch({ label, color, set, onChange }: { label: string; color: string; set: boolean; onChange: (c: string | null) => void }) {
  return (
    <li className="flex items-center gap-3">
      <ColorInput label={label} color={color} set={set} onChange={onChange} />
      <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
      {set && (
        <button type="button" className="text-xs text-fg-muted underline hover:text-fg" onClick={() => onChange(null)}>
          Reset
        </button>
      )}
    </li>
  );
}

function ColorInput({ label, color, set, onChange }: { label: string; color: string; set: boolean; onChange: (c: string | null) => void }) {
  return (
    <input
      type="color"
      aria-label={`Colour: ${label}`}
      title={set ? `${label}: ${color}` : `${label}: default (${color})`}
      value={color}
      onChange={(e) => onChange(e.target.value)}
      onContextMenu={(e) => {
        if (!set) return;
        e.preventDefault();
        onChange(null);
      }}
      className={`h-8 w-10 cursor-pointer rounded border border-border bg-transparent p-0.5 ${set ? "" : "opacity-45"}`}
    />
  );
}
