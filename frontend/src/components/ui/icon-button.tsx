import type { ComponentProps } from "react";
import { Icon, type IconComponent, type IconMotion } from "@/components/icons";
import { Button as ShadButton } from "@/components/shadcn/button";
import { cn } from "@/lib/cn";
import { LoadingSpinner } from "./loading-spinner";
import { Tooltip, type TooltipProps } from "./tooltip";

type IconButtonVariant = "ghost" | "outline" | "secondary" | "primary" | "danger";
type IconButtonSize = "sm" | "md" | "lg";

const variantMap = {
  ghost: "ghost",
  outline: "outline",
  secondary: "secondary",
  primary: "default",
  danger: "ghost",
} as const satisfies Record<IconButtonVariant, string>;

const sizes = {
  sm: { size: "icon-sm", icon: 16 },
  md: { size: "icon", icon: 18 },
  lg: { size: "icon-lg", icon: 20 },
} as const satisfies Record<IconButtonSize, { size: string; icon: number }>;

export type IconButtonProps = Omit<ComponentProps<"button">, "children"> & {
  icon: IconComponent;
  /** Required: icon-only controls must have an accessible name. Also used as the tooltip text. */
  label: string;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  motion?: IconMotion;
  loading?: boolean;
  /** Show `label` in a tooltip on hover/focus. */
  tooltip?: boolean;
  tooltipSide?: TooltipProps["side"];
};

/** Icon-only shadcn/ui Button with a required accessible label and optional tooltip. */
export function IconButton({
  icon,
  label,
  variant = "ghost",
  size = "md",
  motion = "pop",
  loading = false,
  tooltip = false,
  tooltipSide = "bottom",
  disabled,
  type = "button",
  className,
  ...props
}: IconButtonProps) {
  const { size: shadSize, icon: iconSize } = sizes[size];
  const button = (
    <ShadButton
      type={type}
      variant={variantMap[variant]}
      size={shadSize}
      aria-label={label}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(variant === "outline" && "text-fg-muted hover:text-fg", variant === "danger" && "hover:bg-danger-soft hover:text-danger-soft-fg", className)}
      {...props}
    >
      {loading ? <LoadingSpinner size={iconSize} label={null} /> : <Icon icon={icon} size={iconSize} motion={motion} />}
    </ShadButton>
  );

  return tooltip ? (
    <Tooltip content={label} side={tooltipSide}>
      {button}
    </Tooltip>
  ) : (
    button
  );
}
