"use client";

import { useState } from "react";
import { Button, Input, Modal, Select, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { awpApi, UNITS, type Focal } from "./api";
import { unitStyle } from "./ui";

/** Who the focal person of this unit is. An Administrator can change it here. */
export function FocalBar({ unit }: { unit: number }) {
  const { user } = useAuth();
  const request = useRequest((signal) => awpApi.focals(signal), ["awp-focals"]);
  const [editing, setEditing] = useState(false);
  const focal = request.data?.find((f) => f.unit === unit);
  // The same person looking after other teams too.
  const also = focal ? request.data!.filter((f) => f.unit !== unit && (focal.user_id ? f.user_id === focal.user_id : f.name === focal.name)) : [];

  return (
    <div style={unitStyle(unit)} className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-(--unit) px-4 py-2.5 text-white">
      <span className="text-sm">Focal person</span>
      <span className="text-base font-bold">{request.error ? "Could not load" : !request.data ? "…" : (focal?.name ?? "Not set yet")}</span>
      {also.length > 0 && <span className="text-xs">also focal of {also.map((f) => UNITS[f.unit]).sort().join(", ")}</span>}
      {user?.is_super && request.data && (
        <Button size="sm" variant="outline" className="ml-auto bg-white text-black" onClick={() => setEditing(true)}>
          {focal ? "Change" : "Add focal person"}
        </Button>
      )}
      {editing && (
        <FocalModal
          unit={unit}
          focal={focal}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            request.refetch();
          }}
        />
      )}
    </div>
  );
}

function FocalModal({ unit, focal, onClose, onSaved }: { unit: number; focal?: Focal; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const members = useRequest((signal) => awpApi.members(signal), ["awp-members"]);
  const [account, setAccount] = useState(focal?.user_id ? String(focal.user_id) : "typed");
  const [name, setName] = useState(focal && !focal.user_id ? focal.name : "");
  const save = useAsyncAction(async () => {
    try {
      await awpApi.setFocal(unit, { user_id: account === "typed" ? null : Number(account), name: account === "typed" ? name : "" });
      toast.success("Saved");
      onSaved();
    } catch (e) {
      toast.error("Could not save", { description: getErrorMessage(e) });
    }
  });

  return (
    <Modal open onClose={onClose} title={`Focal person of ${UNITS[unit]}`} description="A focal person with a login account can edit this part. Choose the same account in another team to make them focal there too.">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save.run();
        }}
      >
        <Select
          aria-label="Account"
          className="w-full"
          value={account}
          onValueChange={setAccount}
          options={[{ value: "typed", label: "No login account: type a name" }, ...(members.data ?? []).map((m) => ({ value: String(m.id), label: `${m.name} (${m.email})` }))]}
        />
        {account === "typed" && <Input id="awp-focal-name" aria-label="Name" placeholder="Name (leave empty to remove)" maxLength={150} value={name} onChange={(e) => setName(e.target.value)} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={save.pending}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
