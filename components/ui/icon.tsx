import type { CSSProperties } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Briefcase,
  ChartScatter,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Code,
  Compass,
  Download,
  ExternalLink,
  FileText,
  Flame,
  Filter,
  Github,
  Globe,
  Info,
  Link2,
  Link2Off,
  Linkedin,
  ListChecks,
  Loader2,
  LogOut,
  MapPin,
  MessagesSquare,
  MessageSquareWarning,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  RotateCw,
  Share2,
  Sprout,
  StickyNote,
  Sun,
  Trash2,
  Upload,
  User,
  Users,
  X,
  BarChart3,
  CalendarDays,
  Clock,
  Columns3,
  Ellipsis,
  GripVertical,
  Kanban,
  LayoutList,
  Mic,
  NotebookPen,
  Search,
  Table2,
  CornerDownLeft,
  PanelRight,
  Sparkles,
  KeyRound,
  Plug,
  Copy,
  Settings,
  Sunrise,
  WandSparkles,
  Send,
  Ghost,
  BellRing,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Single icon entry point for the app (lucide only).
 *
 * Names are short, stable keys so call sites read like the old Tabler classes
 * they replaced. Icons size to `1em`, so a parent's (or the style prop's)
 * `font-size` controls them exactly like the old icon font did.
 */
const ICONS = {
  "arrow-right": ArrowRight,
  "arrow-up-right": ArrowUpRight,
  bookmark: Bookmark,
  briefcase: Briefcase,
  chart: ChartScatter,
  check: Check,
  "chevron-down": ChevronDown,
  "chevron-right": ChevronRight,
  "chevron-up": ChevronUp,
  code: Code,
  compass: Compass,
  download: Download,
  edit: Pencil,
  "external-link": ExternalLink,
  "file-pdf": FileText,
  flame: Flame,
  filter: Filter,
  github: Github,
  globe: Globe,
  info: Info,
  link: Link2,
  "link-off": Link2Off,
  "list-check": ListChecks,
  linkedin: Linkedin,
  loader: Loader2,
  logout: LogOut,
  "map-pin": MapPin,
  messages: MessagesSquare,
  feedback: MessageSquareWarning,
  moon: Moon,
  note: StickyNote,
  pencil: Pencil,
  plus: Plus,
  refresh: RefreshCw,
  rotate: RotateCw,
  share: Share2,
  sprout: Sprout,
  sun: Sun,
  trash: Trash2,
  upload: Upload,
  user: User,
  users: Users,
  x: X,
  "bar-chart": BarChart3,
  calendar: CalendarDays,
  clock: Clock,
  columns: Columns3,
  more: Ellipsis,
  grip: GripVertical,
  kanban: Kanban,
  "layout-list": LayoutList,
  mic: Mic,
  notebook: NotebookPen,
  search: Search,
  table: Table2,
  enter: CornerDownLeft,
  "panel-right": PanelRight,
  sparkles: Sparkles,
  key: KeyRound,
  plug: Plug,
  copy: Copy,
  settings: Settings,
  sunrise: Sunrise,
  wand: WandSparkles,
  send: Send,
  ghost: Ghost,
  bell: BellRing,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

interface IconProps {
  name: IconName;
  className?: string;
  style?: CSSProperties;
  /** Accessible label. Omit for decorative icons (the default), which are hidden from assistive tech. */
  label?: string;
}

export function Icon({ name, className, style, label }: IconProps) {
  const Cmp = ICONS[name];
  return (
    <Cmp
      width="1em"
      height="1em"
      strokeWidth={2}
      className={cn("icon inline-block shrink-0 align-[-0.125em]", name === "loader" && "animate-spin", className)}
      style={style}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? "img" : undefined}
    />
  );
}
