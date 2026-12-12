"use client";

import { ChevronDown, Download, FileSpreadsheet, FileText } from "@/components/icons";
import { Button, Dropdown, useToast, type DropdownItem } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api";
import { useAuth } from "@/providers/auth-provider";
import { monthlyReportApi, type MonthlyReportFilters } from "./api";

/**
 * Export menu of the report pages: the monthly PDF report for management (opens the print page for the
 * same month and campus) and the Excel workbook with the same filters (needs the Export permission).
 */
export function ReportExportMenu({ month, campusId, excelFilters }: { month?: string | null; campusId?: string; excelFilters: MonthlyReportFilters }) {
  const { can } = useAuth();
  const toast = useToast();
  const excel = useAsyncAction(() => monthlyReportApi.export(excelFilters), {
    onError: (err) => toast.error("Could not export the Excel file", { description: getErrorMessage(err) }),
  });

  const query = new URLSearchParams();
  if (month) query.set("month", month);
  if (campusId) query.set("campus_id", campusId);
  const pdfHref = `/monthly-report/print${query.size ? `?${query}` : ""}`;

  const items: DropdownItem[] = [
    {
      id: "pdf",
      label: "PDF report (.pdf)",
      icon: FileText,
      description: "Monthly Enrollment Report for top management, signed by the Registrar Manager",
      onSelect: () => window.open(pdfHref, "_blank", "noopener"),
    },
  ];
  if (can("monthly-report.export")) {
    items.push({
      id: "excel",
      label: "Excel (.xlsx)",
      icon: FileSpreadsheet,
      description: "Every month and campus, plus the comparison, with these filters",
      onSelect: () => void excel.run(),
    });
  }

  return (
    <Dropdown
      align="end"
      trigger={(props) => (
        <Button variant="outline" leftIcon={Download} rightIcon={ChevronDown} loading={excel.pending} loadingText="Exporting…" {...props}>
          Export
        </Button>
      )}
      items={items}
    />
  );
}
