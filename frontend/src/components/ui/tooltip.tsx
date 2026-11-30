"use client";

import { useState, type ReactNode } from "react";
import {
  Tooltip as ShadTooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/shadcn/tooltip";

export type TooltipProps = {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  /** Delay before showing on hover. Keyboard focus shows it immediately. */
  delayMs?: number;
  disabled?: boolean;
  /** Replaces the wrapper's default "inline-flex" display. Use "flex w-full" for block children. */
  className?: string;
};

/**
 * shadcn/ui (Radix) Tooltip. Supplementary hint only: never put essential information or interactive
 * content in a tooltip. The children are wrapped in a span that acts as the trigger, so any element
 * (including disabled buttons' wrappers and links) can have one.
 */
export function Tooltip({
  content,
  children,
  side = "top",
  align = "center",
  delayMs = 350,
  disabled = false,
  className,
}: TooltipProps) {
  // Always controlled, so toggling `disabled` never remounts the trigger (and never steals focus).
  const [open, setOpen] = useState(false);
  return (
    <ShadTooltip open={open && !disabled} onOpenChange={setOpen} delayDuration={delayMs}>
      <TooltipTrigger asChild>
        <span className={className ?? "inline-flex"}>{children}</span>
      </TooltipTrigger>
      <TooltipContent side={side} align={align} sideOffset={8} className="max-w-64 px-2.5 py-1.5 font-medium">
        {content}
      </TooltipContent>
    </ShadTooltip>
  );
}
