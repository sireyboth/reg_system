"use client";

import type { ReactNode } from "react";
import { FileSpreadsheet } from "@/components/icons";
import { Button, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { attendanceApi } from "./api";

/** One click, one Excel file with two sheets: the attendance list and the E-Grade. */
export function ExportButton({ classId, size, children = "Export Excel" }: { classId: number; size?: "sm"; children?: ReactNode }) {
  const { can } = useAuth();
  const toast = useToast();
  const run = useAsyncAction(() => attendanceApi.export(classId), {
    onSuccess: () => toast.success("Excel file downloaded", { description: "It has two sheets: Attendance and E-Grade." }),
    onError: (e) => toast.error("Export failed", { description: getErrorMessage(e) }),
  });
  if (!can("attendance.export")) return null;
  return (
    <Button variant="outline" size={size} leftIcon={FileSpreadsheet} loading={run.pending} title="Attendance and E-Grade in one Excel file" onClick={() => void run.run()}>
      {children}
    </Button>
  );
}
