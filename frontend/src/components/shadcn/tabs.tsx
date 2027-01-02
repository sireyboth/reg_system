"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Tabs as TabsPrimitive } from "radix-ui"

function Tabs({
  className,
  orientation = "horizontal",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      orientation={orientation}
      className={cn(
        "group/tabs flex gap-2 data-[orientation=horizontal]:flex-col",
        className
      )}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  // justify-start: centred tabs wider than the screen lose their first one past the left edge.
  "tab-strip group/tabs-list inline-flex w-fit max-w-full items-center justify-start overflow-x-auto text-muted-foreground group-data-[orientation=vertical]/tabs:overflow-visible group-data-[orientation=vertical]/tabs:h-fit group-data-[orientation=vertical]/tabs:flex-col",
  {
    variants: {
      variant: {
        /** Segmented control: pills on a muted track. */
        default: "rounded-xl bg-muted p-1 group-data-[orientation=horizontal]/tabs:h-10",
        /** Underlined tabs on a bottom rule. */
        line: "w-full justify-start gap-1 overflow-x-auto border-b border-border bg-transparent group-data-[orientation=horizontal]/tabs:h-10",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function TabsList({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  )
}

function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "motion-host relative inline-flex h-full shrink-0 items-center justify-center gap-2 px-3 text-sm font-medium whitespace-nowrap text-fg-muted outline-none",
        "transition-[color,background-color,box-shadow] duration-[var(--duration-fast)] hover:text-fg",
        "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50",
        "group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start",
        // segmented
        "group-data-[variant=default]/tabs-list:grow group-data-[variant=default]/tabs-list:rounded-lg",
        "group-data-[variant=default]/tabs-list:data-[state=active]:bg-surface group-data-[variant=default]/tabs-list:data-[state=active]:text-fg group-data-[variant=default]/tabs-list:data-[state=active]:shadow-sm",
        // line: a primary underline under the active tab
        "group-data-[variant=line]/tabs-list:rounded-t-md group-data-[variant=line]/tabs-list:data-[state=active]:text-fg",
        "after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary after:opacity-0 after:transition-opacity after:duration-[var(--duration-base)]",
        "group-data-[variant=line]/tabs-list:data-[state=active]:after:opacity-100",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("flex-1 outline-none data-[state=active]:animate-in data-[state=active]:fade-in-0", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
