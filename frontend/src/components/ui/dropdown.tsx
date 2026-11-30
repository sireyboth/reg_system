"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon, type IconComponent } from "@/components/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/shadcn/dropdown-menu";
import { cn } from "@/lib/cn";

export type DropdownItem =
  | {
      type?: "item";
      id: string;
      label: ReactNode;
      icon?: IconComponent;
      description?: ReactNode;
      onSelect: () => void;
      danger?: boolean;
      disabled?: boolean;
    }
  | { type: "separator"; id: string }
  | { type: "label"; id: string; label: ReactNode };

/**
 * Props to spread onto the trigger element. Radix attaches the real behaviour (pointer/keyboard
 * opening, aria-controls, focus return) through the wrapper, so these mostly keep older trigger
 * render functions working.
 */
export type DropdownTriggerProps = {
  ref: React.RefObject<HTMLButtonElement | null>;
  onClick: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  "aria-haspopup": "menu";
  "aria-expanded": boolean;
};

export type DropdownProps = {
  /** Render the trigger and spread the provided props onto a <button> (or Button / IconButton). */
  trigger: (props: DropdownTriggerProps) => ReactNode;
  items: DropdownItem[];
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  /** Optional content above the items, e.g. the signed-in user's name. */
  header?: ReactNode;
  className?: string;
};

const noop = () => {};

/** shadcn/ui (Radix) DropdownMenu driven by an items array. */
export function Dropdown({ trigger, items, side = "bottom", align = "start", header, className }: DropdownProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pendingAction = useRef<(() => void) | null>(null);

  return (
    // Non-modal: an item may open a Dialog (e.g. "Log out" → confirmation), and a modal menu would
    // fight the dialog over focus and pointer-events while closing.
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        {trigger({
          ref: triggerRef,
          onClick: noop,
          onKeyDown: noop,
          "aria-haspopup": "menu",
          "aria-expanded": open,
        })}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={side}
        align={align}
        sideOffset={6}
        className={className}
        // The selected action runs only after the menu has finished closing and focus is back on the
        // trigger. An action that opens a dialog then starts exactly like a normal button click,
        // instead of hiding a still-focused, still-animating menu from assistive technology.
        onCloseAutoFocus={() => {
          const action = pendingAction.current;
          pendingAction.current = null;
          if (action) window.setTimeout(action, 0);
        }}
      >
        {header && <div className="mb-1 border-b border-border px-2.5 pb-2 pt-1.5">{header}</div>}
        {items.map((item) => {
          if (item.type === "separator") return <DropdownMenuSeparator key={item.id} />;
          if (item.type === "label") return <DropdownMenuLabel key={item.id}>{item.label}</DropdownMenuLabel>;
          return (
            <DropdownMenuItem
              key={item.id}
              disabled={item.disabled}
              variant={item.danger ? "destructive" : "default"}
              onSelect={() => {
                pendingAction.current = item.onSelect;
              }}
            >
              {item.icon && <Icon icon={item.icon} size={16} motion="pop" className={cn(!item.danger && "text-fg-muted")} />}
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{item.label}</span>
                {item.description && <span className="text-xs text-fg-muted">{item.description}</span>}
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
