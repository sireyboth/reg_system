"use client";

import { useState } from "react";
import { PenLine } from "@/components/icons";
import { Button, Card, Input, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import type { RosterSigner } from "./api";
import { CardHeading, ToneIcon, type Tone } from "./ui";

const SIGNER_TONES: Tone[] = ["indigo", "purple", "orange", "cyan"];

/**
 * Four signature blocks (heading, office / position, name) printed under a sheet, saved per exam period.
 * Used for the roster and the score list, which are signed by different people. A block left blank is not printed.
 */
export function SignersEditor({
  signers,
  labels,
  description,
  editable,
  save: saveSigners,
  onSaved,
}: {
  signers: RosterSigner[];
  /** One label per block, left to right. */
  labels: string[];
  description: string;
  editable: boolean;
  save: (signers: RosterSigner[]) => Promise<RosterSigner[]>;
  onSaved?: (signers: RosterSigner[]) => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState(signers);
  const [prev, setPrev] = useState(signers);
  if (prev !== signers) {
    setPrev(signers);
    setDraft(signers);
  }
  const changed = JSON.stringify(draft) !== JSON.stringify(signers);
  const save = useAsyncAction(() => saveSigners(draft), {
    onSuccess: (saved) => {
      toast.success("Signers saved");
      onSaved?.(saved);
    },
    onError: (err) => toast.error("Not saved", { description: getErrorMessage(err) }),
  });
  const set = (i: number, key: keyof RosterSigner, value: string) => setDraft((d) => d.map((s, j) => (j === i ? { ...s, [key]: value } : s)));

  return (
    <Card
      title={<CardHeading icon={PenLine} tone="purple">Signature blocks</CardHeading>}
      description={description}
      actions={
        editable && (
          <Button size="sm" variant="outline" onClick={() => void save.run()} loading={save.pending} disabled={!changed}>
            Save
          </Button>
        )
      }
    >
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {draft.map((s, i) => (
          <fieldset key={i} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface-muted p-3">
            <legend className="sr-only">{labels[i]}</legend>
            <p aria-hidden="true" className="mb-1 flex items-center gap-2 text-sm font-semibold">
              <ToneIcon icon={PenLine} tone={SIGNER_TONES[i]} size="sm" />
              {labels[i]}
            </p>
            <Input label="Heading" value={s.heading} disabled={!editable} onChange={(e) => set(i, "heading", e.target.value)} />
            <Input label="Office / position" value={s.position} disabled={!editable} onChange={(e) => set(i, "position", e.target.value)} />
            <Input label="Name" value={s.name} disabled={!editable} onChange={(e) => set(i, "name", e.target.value)} />
          </fieldset>
        ))}
      </div>
      {changed && <p className="mt-3 text-xs text-warning-soft-fg">Save first; Print / PDF and Excel use the saved blocks.</p>}
    </Card>
  );
}
