import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

/*
 * shadcn/ui Badge with the app's tones added (neutral/primary/success/warning/danger/info are soft
 * tinted pills; default/secondary/destructive/outline are shadcn's originals on our tokens).
 */
const badgeVariants = cva(
  "inline-flex h-[22px] w-fit shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-full border px-2 text-xs font-semibold whitespace-nowrap transition-[color,box-shadow] focus-visible:ring-[3px] focus-visible:ring-ring/30 [&>svg]:pointer-events-none",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground [a&]:hover:bg-primary-hover",
        secondary: "border-transparent bg-secondary text-secondary-foreground [a&]:hover:bg-surface-active",
        destructive: "border-transparent bg-destructive text-destructive-foreground [a&]:hover:bg-danger-hover",
        outline: "border-border text-foreground [a&]:hover:bg-accent [a&]:hover:text-accent-foreground",
        neutral: "border-transparent bg-surface-active text-fg-muted",
        primary: "border-transparent bg-primary-soft text-primary-soft-fg",
        success: "border-transparent bg-success-soft text-success-soft-fg",
        warning: "border-transparent bg-warning-soft text-warning-soft-fg",
        danger: "border-transparent bg-danger-soft text-danger-soft-fg",
        info: "border-transparent bg-info-soft text-info-soft-fg",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
