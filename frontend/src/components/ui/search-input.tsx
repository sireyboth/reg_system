"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { Icon, Search, X } from "@/components/icons";
import { Input as ShadInput } from "@/components/shadcn/input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/cn";
import { IconButton } from "./icon-button";
import { LoadingSpinner } from "./loading-spinner";

export type SearchInputProps = Omit<ComponentProps<"input">, "value" | "defaultValue" | "onChange" | "type"> & {
  /** Initial text. The input manages its own text so typing never waits on a parent render. */
  defaultValue?: string;
  /** Called with the debounced, trimmed value. Wire this to your request key, not to every keystroke. */
  onSearch: (value: string) => void;
  debounceMs?: number;
  /** Shows a spinner while the search request is in flight. */
  loading?: boolean;
  label?: string;
};

/** shadcn/ui Input with a search icon, debounced `onSearch`, a clear button and Escape-to-clear. */
export function SearchInput({
  defaultValue = "",
  onSearch,
  debounceMs = 300,
  loading = false,
  label = "Search",
  placeholder = "Search…",
  className,
  ...props
}: SearchInputProps) {
  const id = useId();
  const [value, setValue] = useState(defaultValue);
  const debounced = useDebouncedValue(value.trim(), debounceMs);
  const inputRef = useRef<HTMLInputElement>(null);

  const onSearchRef = useRef(onSearch);
  useLayoutEffect(() => {
    onSearchRef.current = onSearch;
  });

  const lastSent = useRef(defaultValue.trim());
  useEffect(() => {
    if (debounced === lastSent.current) return;
    lastSent.current = debounced;
    onSearchRef.current(debounced);
  }, [debounced]);

  const clear = () => {
    setValue("");
    lastSent.current = "";
    onSearchRef.current("");
    inputRef.current?.focus();
  };

  return (
    <div className={cn("relative w-full", className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Icon
        icon={Search}
        size={16}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle"
      />
      <ShadInput
        ref={inputRef}
        id={id}
        type="search"
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            clear();
          }
        }}
        className="pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden"
        {...props}
      />
      <div className="absolute inset-y-0 right-0.5 flex items-center">
        {loading ? (
          <LoadingSpinner size={16} label="Searching" className="size-8 text-fg-subtle" />
        ) : (
          value && (
            <IconButton icon={X} label="Clear search" size="sm" motion="rotate" onClick={clear} className="text-fg-subtle animate-in fade-in-0" />
          )
        )}
      </div>
    </div>
  );
}
