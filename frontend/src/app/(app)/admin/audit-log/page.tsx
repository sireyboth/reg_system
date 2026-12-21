import { Suspense } from "react";
import type { Metadata } from "next";
import { AuditLogView } from "@/features/audit-log/audit-log-view";

export const metadata: Metadata = { title: "Audit Log" };

export default function AuditLogPage() {
  // useSearchParams (?user_id=, from the Users page) needs a Suspense boundary for the static shell.
  return (
    <Suspense>
      <AuditLogView />
    </Suspense>
  );
}
