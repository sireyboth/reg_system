/**
 * The single source of icons for the whole app. Import icons from here, never from `lucide-react`
 * directly, so the set stays consistent (one library, one stroke width) and is easy to audit.
 * Add new icons to the export list below.
 */
import type { LucideIcon, LucideProps } from "lucide-react";
import { cn } from "@/lib/cn";

export type { LucideIcon as IconComponent } from "lucide-react";

export {
  Activity,
  Award,
  CalendarClock,
  DoorOpen,
  FileStack,
  Hourglass,
  Paperclip,
  ArrowLeft,
  ArrowLeftRight,
  FilePenLine,
  Trash2,
  TriangleAlert,
  ChevronsRight,
  UserX,
  Layers,
  List,
  Tag,
  Timer,
  Unlink,
  Link2,
  Armchair,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  FileUp,
  ListChecks,
  MapPin,
  PenLine,
  Sparkles,
  UserCheck,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Bell,
  Bookmark,
  BookOpen,
  BookPlus,
  Building,
  Camera,
  Calculator,
  CalendarDays,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  ChevronUp,
  Circle,
  CircleCheck,
  CircleExclamationPoint,
  CircleX,
  Clock,
  Code,
  Copy,
  Database,
  DollarSign,
  Download,
  Ellipsis,
  EllipsisVertical,
  ExternalLink,
  Eye,
  Maximize2,
  Phone,
  Shirt,
  Smartphone,
  BotOff,
  Focus,
  Send,
  IdCard,
  ImageOff,
  Printer,
  QrCode,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Gauge,
  Globe,
  GraduationCap,
  History,
  House,
  Inbox,
  Info,
  KeyRound,
  LayoutDashboard,
  LoaderCircle,
  Lock,
  LockOpen,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  MessageSquareWarning,
  Minus,
  Monitor,
  Moon,
  PanelLeft,
  PanelLeftClose,
  Palette,
  PanelLeftOpen,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  SlidersHorizontal,
  SearchX,
  Server,
  Settings,
  Shapes,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Table,
  Trash,
  TrendingUp,
  TriangleExclamationPoint,
  Upload,
  User,
  UserPlus,
  Users,
  Wallet,
  X,
} from "lucide-react";

/**
 * Interaction motion played when the nearest `.motion-host` ancestor (buttons, nav items) is
 * hovered or focused. Purposeful and one-shot — nothing animates continuously except spinners.
 */
export type IconMotion = "none" | "nudge" | "nudge-left" | "nudge-down" | "pop" | "rotate" | "spin" | "wiggle";

export type IconProps = Omit<LucideProps, "ref"> & {
  icon: LucideIcon;
  size?: number;
  motion?: IconMotion;
};

export function Icon({ icon: Glyph, size = 18, motion = "none", className, ...props }: IconProps) {
  return (
    <Glyph
      size={size}
      strokeWidth={1.75}
      aria-hidden="true"
      focusable="false"
      className={cn("icon shrink-0", motion !== "none" && `icon-motion-${motion}`, className)}
      {...props}
    />
  );
}
