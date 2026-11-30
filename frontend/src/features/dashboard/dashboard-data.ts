/**
 * SAMPLE DATA for the analytics dashboard design. Nothing here comes from the backend yet; replace
 * each block with an API call when the registration, finance and student modules exist.
 */
import {
  Bookmark,
  Building,
  Calculator,
  ChartColumn,
  Clock,
  Code,
  DollarSign,
  Globe,
  UserPlus,
  Wallet,
  type IconComponent,
} from "@/components/icons";
import type { IconTileTone } from "@/components/ui/icon-tile";

export type Tone = Exclude<IconTileTone, "neutral">;

/** Total students per term: bar height (% of tallest) and the share of new students (green). */
export const studentBars = [
  { label: "Term 1, 2025", height: 80, newShare: 0.55 },
  { label: "Term 2, 2025", height: 60, newShare: 0.5 },
  { label: "Term 3, 2025", height: 92, newShare: 0.55 },
  { label: "Term 1, 2026", height: 88, newShare: 0.75 },
  { label: "Term 2, 2026", height: 56, newShare: 0.45 },
];

/** Fees collected vs. invoiced per month, % of the tallest bar. */
export const feeBars = [
  { label: "Jul", collected: 58, invoiced: 46 },
  { label: "Aug", collected: 92, invoiced: 82 },
  { label: "Sep", collected: 56, invoiced: 66 },
  { label: "Oct", collected: 26, invoiced: 36 },
  { label: "Nov", collected: 90, invoiced: 80 },
];

/** Applications per month over the last year (SVG polyline points in a 260×80 box). */
export const applicationTrend = "0,62 25,62 50,48 75,48 100,56 125,56 150,52 175,66 200,66 225,38 245,10 260,10";

export const miniStats: {
  icon: IconComponent;
  tone: Tone;
  delta: string;
  up: boolean;
  value: string;
  label: string;
  period: string;
}[] = [
  { icon: UserPlus, tone: "green", delta: "+22%", up: true, value: "386", label: "New Enrollments", period: "Last 30 days" },
  { icon: DollarSign, tone: "blue", delta: "-16%", up: false, value: "$46.9k", label: "Outstanding Fees", period: "This term" },
  { icon: Bookmark, tone: "orange", delta: "+38%", up: true, value: "128", label: "Scholarships Granted", period: "This year" },
];

export const programs: { label: string; percent: number; color: string; dark: boolean }[] = [
  { label: "Computer Science", percent: 96, color: "var(--chart-blue)", dark: false },
  { label: "Business Admin.", percent: 88, color: "var(--chart-green)", dark: true },
  { label: "Accounting", percent: 80, color: "var(--chart-orange)", dark: true },
  { label: "English", percent: 68, color: "var(--chart-purple)", dark: false },
  { label: "Civil Eng.", percent: 52, color: "var(--chart-rose)", dark: false },
  { label: "Tourism", percent: 45, color: "var(--chart-grey)", dark: true },
];

export const funnel: { label: string; note: string; up: boolean; change: string }[] = [
  { label: "Started form", note: "538 applicants", up: true, change: "20.3%" },
  { label: "Submitted", note: "446 applications", up: true, change: "6.3%" },
  { label: "Documents verified", note: "412 applications", up: false, change: "9.56%" },
  { label: "Enrolled", note: "386 students", up: true, change: "2.62%" },
];

export type DeskChannel = "staff" | "online" | "walk-in";

export const desk: Record<
  DeskChannel,
  { name: string; role: string; metric: string; count: string; fees: string; growth: string }
> = {
  staff: { name: "Sok Dara", role: "Registration Officer", metric: "Processed today", count: "42 Applications", fees: "$78,263", growth: "14.78%" },
  online: { name: "Online portal", role: "Channel", metric: "Submitted today", count: "31 Forms", fees: "$52,410", growth: "18.20%" },
  "walk-in": { name: "Front desk", role: "Channel", metric: "Visitors today", count: "64 People", fees: "$25,853", growth: "6.05%" },
};

export const deskTeam = ["Sok Dara", "Kim Vuthy", "Lim Pisey", "Heng Rithy"];

export const feeRows: { icon: IconComponent; tone: Tone; label: string; note: string; value: string; change: string }[] = [
  { icon: Clock, tone: "blue", label: "Tuition", note: "Semester fees", value: "$12,623", change: "20.3%" },
  { icon: DollarSign, tone: "green", label: "Registration", note: "Application, Admission", value: "$5,600", change: "16.2%" },
  { icon: Wallet, tone: "orange", label: "Other fees", note: "Uniform, Library", value: "$3,200", change: "10.5%" },
];

/** Fees collected per weekday, % of the tallest bar. */
export const weekBars = [
  { day: "MO", height: 14 },
  { day: "TU", height: 64 },
  { day: "WE", height: 46 },
  { day: "TH", height: 80 },
  { day: "FR", height: 32 },
  { day: "SA", height: 26 },
  { day: "SU", height: 56 },
];

export const payments: { code: string; tone: Tone; ref: string; method: string; date: string; amount: string; student: string }[] = [
  { code: "ABA", tone: "blue", ref: "*5688", method: "Bank transfer", date: "28/Nov", amount: "$2,820", student: "Sok Dara" },
  { code: "ACL", tone: "green", ref: "*8562", method: "Bank transfer", date: "28/Nov", amount: "$1,450", student: "Kim Vuthy" },
  { code: "CASH", tone: "orange", ref: "R-0421", method: "Cash at desk", date: "27/Nov", amount: "$500", student: "Lim Pisey" },
  { code: "WING", tone: "purple", ref: "*5238", method: "Mobile wallet", date: "27/Nov", amount: "$750", student: "Heng Rithy" },
  { code: "ABA", tone: "blue", ref: "*7710", method: "KHQR", date: "26/Nov", amount: "$1,200", student: "Chan Sreymom" },
  { code: "CASH", tone: "orange", ref: "R-0419", method: "Cash at desk", date: "26/Nov", amount: "$950", student: "Nget Sophea" },
];

export type ApplicationStatus = "Approved" | "In review" | "Missing docs" | "Rejected";
export type FeeStatus = "Paid" | "Unpaid" | "Refunded";

export const applications: {
  id: string;
  program: string;
  icon: IconComponent;
  tone: Tone;
  name: string;
  submitted: string;
  docs: number;
  fee: FeeStatus;
  status: ApplicationStatus;
}[] = [
  { id: "APP-2026-0386", program: "Computer Science", icon: Code, tone: "green", name: "Sok Dara", submitted: "30 Nov 2026", docs: 4, fee: "Paid", status: "Approved" },
  { id: "APP-2026-0385", program: "Accounting", icon: Calculator, tone: "orange", name: "Chan Sreymom", submitted: "30 Nov 2026", docs: 3, fee: "Unpaid", status: "In review" },
  { id: "APP-2026-0384", program: "Business Admin.", icon: ChartColumn, tone: "blue", name: "Kim Vuthy", submitted: "29 Nov 2026", docs: 4, fee: "Paid", status: "In review" },
  { id: "APP-2026-0382", program: "Civil Engineering", icon: Building, tone: "rose", name: "Heng Rithy", submitted: "28 Nov 2026", docs: 2, fee: "Unpaid", status: "Missing docs" },
  { id: "APP-2026-0381", program: "Tourism", icon: Globe, tone: "purple", name: "Nget Sophea", submitted: "28 Nov 2026", docs: 1, fee: "Refunded", status: "Rejected" },
];

export const REQUIRED_DOCS = 4;
