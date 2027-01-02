"use client";

import { useState, type ReactNode } from "react";
import { Icon, type IconComponent } from "@/components/icons";
import { Tabs as ShadTabs, TabsContent, TabsList, TabsTrigger } from "@/components/shadcn/tabs";
import { useActiveInView } from "@/hooks/use-active-in-view";

export type TabItem<T extends string = string> = {
  value: T;
  label: ReactNode;
  icon?: IconComponent;
  disabled?: boolean;
  content?: ReactNode;
};

export type TabsProps<T extends string = string> = {
  items: TabItem<T>[];
  /** Controlled value. Omit to let Tabs manage its own state. */
  value?: T;
  defaultValue?: T;
  onChange?: (value: T) => void;
  label?: string;
  /** "line" (default): underlined tabs. "segmented": pill switcher on a muted track. */
  variant?: "line" | "segmented";
  className?: string;
  /** Extra classes for the tab strip, e.g. to make it sticky. */
  listClassName?: string;
};

/** shadcn/ui (Radix) Tabs driven by an items array; arrow keys move between tabs. */
export function Tabs<T extends string = string>({
  items,
  value,
  defaultValue,
  onChange,
  label,
  variant = "line",
  className,
  listClassName,
}: TabsProps<T>) {
  const [internal, setInternal] = useState<T>(defaultValue ?? items[0]?.value);
  const selected = value ?? internal;

  const select = (next: string) => {
    if (value === undefined) setInternal(next as T);
    onChange?.(next as T);
  };

  const strip = useActiveInView<HTMLDivElement>(selected);

  return (
    <ShadTabs value={selected} onValueChange={select} className={className}>
      <TabsList ref={strip} aria-label={label} variant={variant === "segmented" ? "default" : "line"} className={listClassName}>
        {items.map((item) => (
          <TabsTrigger key={item.value} value={item.value} disabled={item.disabled}>
            {item.icon && <Icon icon={item.icon} size={16} motion="pop" />}
            {item.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {items.map(
        (item) =>
          item.content !== undefined && (
            <TabsContent key={item.value} value={item.value} className="pt-3">
              {item.content}
            </TabsContent>
          ),
      )}
    </ShadTabs>
  );
}
