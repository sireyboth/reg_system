"use client";

import { Download, FileSpreadsheet, FileText, GraduationCap } from "@/components/icons";
import { Button, Dropdown, useToast, type DropdownItem } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { useAuth } from "@/providers/auth-provider";
import { attendanceApi } from "./api";
import { saveReportCards } from "./report-card-pdf";

type ExportKind = "attendance" | "grades" | "cards";

/** Every file of one class in one place: on the class card and at the top of the class page. */
export function ExportMenu({ classId, size }: { classId: number; size?: "sm" }) {
  const { can } = useAuth();
  const toast = useToast();
  const run = useAsyncAction(
    async (kind: ExportKind) => {
      if (kind === "attendance") return attendanceApi.export(classId);
      if (kind === "grades") return attendanceApi.exportGrades(classId);
      const { data: list } = await attendanceApi.reportCards({ class_id: classId });
      if (!list.length) throw new Error("There are no students in this class yet.");
      await saveReportCards(list, `report-cards-${list[0].student.batch ?? "class"}-${classId}.pdf`);
    },
    { onError: (e) => toast.error("Export failed", { description: getErrorMessage(e) }) },
  );

  if (!can("attendance.export")) return null;

  const items: DropdownItem[] = [
    { id: "attendance", label: "Attendance sheet", description: "Excel", icon: FileSpreadsheet, onSelect: () => void run.run("attendance") },
    { id: "grades", label: "E-Grade", description: "Excel", icon: GraduationCap, onSelect: () => void run.run("grades") },
  ];
  // Report cards cover all of a student's subjects, so only the office can make them.
  if (can("attendance.create")) {
    items.push({ id: "cards", label: "Report cards", description: "PDF, all students", icon: FileText, onSelect: () => void run.run("cards") });
  }

  return (
    <Dropdown
      align="end"
      items={items}
      trigger={(props) => (
        <Button {...props} variant="outline" size={size} leftIcon={Download} loading={run.pending}>
          Export
        </Button>
      )}
    />
  );
}
