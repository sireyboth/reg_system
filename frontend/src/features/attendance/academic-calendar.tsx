import { formatDate } from "@/features/students/shared";
import type { TermDates } from "./api";

/** "1 Dec 2026 → 31 Mar 2027". */
export const termText = (t: Pick<TermDates, "starts_on" | "ends_on">) => `${formatDate(t.starts_on)} → ${formatDate(t.ends_on)}`;
