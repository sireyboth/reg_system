"use client";

import { useState } from "react";
import { Download } from "@/components/icons";
import { Button, useToast } from "@/components/ui";
import { getErrorMessage } from "@/lib/api/errors";

/**
 * "Export Excel" for a Digital Docs list. The file has the same rows as the list on screen (same tab and
 * search); one download at a time.
 */
export function ExportButton({ onExport, disabled }: { onExport: () => Promise<void>; disabled?: boolean }) {
  const toast = useToast();
  const [pending, setPending] = useState(false);

  const run = async () => {
    if (pending) return;
    setPending(true);
    try {
      await onExport();
    } catch (err) {
      toast.error("Export failed", { description: getErrorMessage(err) });
    } finally {
      setPending(false);
    }
  };

  return (
    <Button variant="outline" size="sm" leftIcon={Download} loading={pending} loadingText="Exporting…" disabled={disabled} onClick={() => void run()}>
      Export Excel
    </Button>
  );
}
