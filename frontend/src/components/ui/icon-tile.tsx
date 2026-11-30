import { Icon, type IconComponent } from "@/components/icons";
import { cn } from "@/lib/cn";

export type IconTileTone = "neutral" | "blue" | "green" | "orange" | "purple" | "rose";

const tones: Record<IconTileTone, string> = {
  neutral: "bg-surface-active text-fg",
  blue: "bg-tile-blue text-chart-blue",
  green: "bg-tile-green text-chart-green",
  orange: "bg-tile-orange text-chart-orange",
  purple: "bg-tile-purple text-chart-purple",
  rose: "bg-tile-rose text-chart-rose",
};

const sizes = { sm: { box: "size-8", icon: 16 }, md: { box: "size-[34px]", icon: 17 }, lg: { box: "size-10", icon: 19 } };

export type IconTileProps = {
  icon: IconComponent;
  tone?: IconTileTone;
  size?: keyof typeof sizes;
  className?: string;
};

/** Small coloured square holding an icon, used in stat cards, lists and table rows. Decorative. */
export function IconTile({ icon, tone = "neutral", size = "md", className }: IconTileProps) {
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center rounded-md", tones[tone], sizes[size].box, className)}>
      <Icon icon={icon} size={sizes[size].icon} />
    </span>
  );
}

/** Tailwind classes for a tone, for elements that are not icon tiles (e.g. text badges). */
export function iconTileToneClass(tone: IconTileTone) {
  return tones[tone];
}
