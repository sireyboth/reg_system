import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { Icon, type IconComponent, type IconMotion } from "@/components/icons";
import { Button as ShadButton, buttonVariants } from "@/components/shadcn/button";
import { cn } from "@/lib/cn";
import { LoadingSpinner } from "./loading-spinner";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "danger-soft";
export type ButtonSize = "sm" | "md" | "lg";

/** App variant names → shadcn variant names. */
const variantMap = {
  primary: "default",
  secondary: "secondary",
  outline: "outline",
  ghost: "ghost",
  danger: "destructive",
  "danger-soft": "destructive-soft",
} as const satisfies Record<ButtonVariant, string>;

const sizeMap = { sm: "sm", md: "default", lg: "lg" } as const satisfies Record<ButtonSize, string>;

const iconSizes: Record<ButtonSize, number> = { sm: 14, md: 16, lg: 18 };

type ButtonStyleProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
};

/** Shared so other elements (links, labels) can look exactly like buttons. */
export function buttonClasses({ variant = "primary", size = "md", fullWidth }: ButtonStyleProps = {}) {
  return cn(buttonVariants({ variant: variantMap[variant], size: sizeMap[size] }), fullWidth && "w-full");
}

type ButtonContentProps = {
  leftIcon?: IconComponent;
  rightIcon?: IconComponent;
  iconMotion?: IconMotion;
  size?: ButtonSize;
  loading?: boolean;
  children?: ReactNode;
};

function ButtonContent({ leftIcon, rightIcon, iconMotion, size = "md", loading, children }: ButtonContentProps) {
  const iconSize = iconSizes[size];
  return (
    <>
      {loading ? (
        <LoadingSpinner size={iconSize} label={null} />
      ) : (
        leftIcon && <Icon icon={leftIcon} size={iconSize} motion={iconMotion ?? "pop"} />
      )}
      {children != null && <span className="truncate">{children}</span>}
      {rightIcon && <Icon icon={rightIcon} size={iconSize} motion={iconMotion ?? "nudge"} />}
    </>
  );
}

export type ButtonProps = ComponentProps<"button"> &
  ButtonStyleProps &
  Omit<ButtonContentProps, "children"> & {
    /** Shows a spinner, disables the button and sets aria-busy. */
    loading?: boolean;
    /** Text shown while loading, e.g. "Saving…". Defaults to the normal label. */
    loadingText?: ReactNode;
  };

/** shadcn/ui Button with the app's API: `loading`, leading/trailing icons and named variants. */
export function Button({
  variant = "primary",
  size = "md",
  fullWidth,
  loading = false,
  loadingText,
  leftIcon,
  rightIcon,
  iconMotion,
  disabled,
  type = "button",
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <ShadButton
      type={type}
      variant={variantMap[variant]}
      size={sizeMap[size]}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(fullWidth && "w-full", className)}
      {...props}
    >
      <ButtonContent
        size={size}
        loading={loading}
        leftIcon={leftIcon}
        rightIcon={loading ? undefined : rightIcon}
        iconMotion={iconMotion}
      >
        {loading && loadingText ? loadingText : children}
      </ButtonContent>
    </ShadButton>
  );
}

export type ButtonLinkProps = ComponentProps<typeof Link> &
  ButtonStyleProps &
  Omit<ButtonContentProps, "loading" | "children"> & { children?: ReactNode };

/** A Next.js <Link> with button styling, for navigation actions. */
export function ButtonLink({
  variant = "primary",
  size = "md",
  fullWidth,
  leftIcon,
  rightIcon,
  iconMotion,
  className,
  children,
  ...props
}: ButtonLinkProps) {
  return (
    <ShadButton asChild variant={variantMap[variant]} size={sizeMap[size]} className={cn(fullWidth && "w-full", className)}>
      <Link {...props}>
        <ButtonContent size={size} leftIcon={leftIcon} rightIcon={rightIcon} iconMotion={iconMotion}>
          {children}
        </ButtonContent>
      </Link>
    </ShadButton>
  );
}
