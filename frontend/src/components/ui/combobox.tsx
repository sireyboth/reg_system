"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Icon } from "@/components/icons";
import { cn } from "@/lib/cn";
import { Field, fieldDescribedBy } from "./field";
import { Popover, PopoverAnchor, PopoverContent } from "./popover";
import type { SelectOption } from "./select";

export type ComboboxProps = {
  options: SelectOption[];
  /** Controlled value. "" shows the placeholder. */
  value: string;
  onValueChange: (value: string) => void;
  id?: string;
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  placeholder?: string;
  /** Shown in the list when nothing matches what was typed. */
  emptyText?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  containerClassName?: string;
  "aria-label"?: string;
};

/** Long lists stay fast: only this many matches are drawn; typing more narrows them down. */
const MAX_SHOWN = 100;

/** Every typed word must appear in the label, in any order ("eng bus" finds "Business English II"). */
function matches(label: string, query: string) {
  // Khmer writes one sound two ways ("្ត" and "្ដ", កណ្តាល / កណ្ដាល): either spelling finds the other.
  const plain = (text: string) => text.toLowerCase().replaceAll("្ដ", "្ត");
  const text = plain(label);
  return plain(query).split(/\s+/).filter(Boolean).every((word) => text.includes(word));
}

/**
 * A Select you can type in: for long lists (subjects, lecturers) where scrolling is slow.
 * Arrow keys move, Enter picks, Escape closes. Use Select for short lists.
 */
export function Combobox({
  options,
  value,
  onValueChange,
  id,
  label,
  hint,
  error,
  placeholder = "Type to search…",
  emptyText = "No matches",
  required,
  disabled,
  className,
  containerClassName,
  "aria-label": ariaLabel,
}: ComboboxProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const listId = `${inputId}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const selected = options.find((o) => o.value === value);
  const found = query ? options.filter((o) => matches(o.label, query)) : options;
  const shown = found.slice(0, MAX_SHOWN);

  const show = () => {
    if (disabled) return;
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (option: SelectOption | undefined) => {
    if (!option || option.disabled) return;
    onValueChange(option.value);
    setOpen(false);
  };
  const move = (step: number) => {
    if (!open) return show();
    setActive((i) => (shown.length ? (i + step + shown.length) % shown.length : 0));
  };

  return (
    <Field id={inputId} label={label} hint={hint} error={error} required={required} className={containerClassName}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          <div className="relative">
            <input
              ref={inputRef}
              id={inputId}
              role="combobox"
              aria-label={ariaLabel}
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
              aria-invalid={error ? true : undefined}
              aria-describedby={fieldDescribedBy(inputId, { hint, error })}
              autoComplete="off"
              required={required}
              disabled={disabled}
              placeholder={open && selected ? selected.label : selected ? undefined : placeholder}
              value={open ? query : (selected?.label ?? "")}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
                if (!open) setOpen(true);
              }}
              onClick={() => !open && show()}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  move(1);
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  move(-1);
                } else if (e.key === "Enter" && open) {
                  // Picks the highlighted match instead of submitting the form.
                  e.preventDefault();
                  pick(shown[active]);
                } else if (e.key === "Escape" && open) {
                  e.preventDefault();
                  e.stopPropagation(); // close the list, not the dialog around it
                  setOpen(false);
                }
              }}
              className={cn(
                "h-9 w-full truncate rounded-lg border border-border bg-[var(--input-bg)] py-2 pr-9 pl-3 text-sm text-fg shadow-sm outline-none transition-[border-color,box-shadow] duration-[var(--duration-fast)] placeholder:text-fg-subtle hover:border-border-strong focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-fg-subtle aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/25",
                open && "border-primary ring-[3px] ring-ring/25",
                className,
              )}
            />
            <button
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              disabled={disabled}
              onClick={() => {
                if (open) setOpen(false);
                else show();
                inputRef.current?.focus();
              }}
              className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-fg-subtle disabled:cursor-not-allowed"
            >
              <Icon icon={ChevronDown} size={16} className={cn("transition-transform", open && "rotate-180")} />
            </button>
          </div>
        </PopoverAnchor>
        <PopoverContent
          align="start"
          sideOffset={6}
          // Focus stays in the input so typing keeps working; a click on the input itself does not close the list.
          onOpenAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            if (inputRef.current?.parentElement?.contains(e.target as Node)) e.preventDefault();
          }}
          className="max-h-72 w-(--radix-popover-trigger-width) min-w-[12rem] overflow-y-auto rounded-xl border-border p-1 shadow-lg"
        >
          <ul id={listId} role="listbox" aria-label={typeof label === "string" ? label : ariaLabel}>
            {shown.map((option, i) => (
              <li
                key={option.value}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={option.value === value}
                aria-disabled={option.disabled || undefined}
                // mousedown, not click: keeps focus in the input.
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(option);
                }}
                onMouseMove={() => active !== i && setActive(i)}
                className={cn(
                  "relative flex cursor-pointer items-center rounded-md py-2 pr-8 pl-2.5 text-sm select-none",
                  i === active && "bg-accent text-accent-foreground",
                  option.disabled && "pointer-events-none opacity-50",
                )}
              >
                <span className="truncate">{option.label}</span>
                {option.value === value && <Icon icon={Check} size={16} className="absolute right-2.5 text-primary" />}
              </li>
            ))}
          </ul>
          {shown.length === 0 && <p className="px-2.5 py-3 text-center text-sm text-fg-muted">{emptyText}</p>}
          {found.length > MAX_SHOWN && (
            <p className="px-2.5 py-2 text-center text-xs text-fg-muted">
              Showing {MAX_SHOWN} of {found.length}. Type more to narrow down.
            </p>
          )}
        </PopoverContent>
      </Popover>
    </Field>
  );
}
