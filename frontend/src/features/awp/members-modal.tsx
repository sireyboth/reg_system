"use client";

import { ErrorState, Modal, PageSkeleton, Select, useToast } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { awpApi, UNIT_ORDER, UNITS } from "./api";

/** Administrators choose the one unit each staff member may edit. */
export function MembersModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const request = useRequest((signal) => awpApi.members(signal), ["awp-members"]);

  const assign = async (id: number, value: string) => {
    try {
      await awpApi.assign(id, value === "none" ? null : Number(value));
      toast.success("Saved");
      request.refetch();
    } catch (e) {
      toast.error("Could not save", { description: getErrorMessage(e) });
    }
  };

  return (
    <Modal open onClose={onClose} title="Team members" description="A member reads the whole plan and edits only their team's part. Add new staff under Administration > Users.">
      {request.error ? (
        <ErrorState onRetry={request.refetch} />
      ) : !request.data ? (
        <PageSkeleton />
      ) : (
        <ul className="space-y-2">
          {request.data.length === 0 && <li className="text-sm text-fg-muted">No staff accounts yet.</li>}
          {request.data.map((m) => (
            <li key={m.id} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-sm">
                <span className="font-semibold">{m.name}</span> <span className="text-fg-muted">{m.email}</span>
              </span>
              <Select
                aria-label={`Team of ${m.name}`}
                className="sm:w-64"
                value={m.unit ? String(m.unit) : "none"}
                onValueChange={(v) => void assign(m.id, v)}
                options={[{ value: "none", label: "Not in a team" }, ...UNIT_ORDER.map((n) => ({ value: String(n), label: UNITS[n] }))]}
              />
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
