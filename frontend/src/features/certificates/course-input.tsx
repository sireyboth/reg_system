"use client";

import { useEffect, useId, useRef, useState, type ClipboardEvent, type FocusEvent, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { certificatesApi, type CourseSuggestion } from "./api";
import { SEARCH_DEBOUNCE_MS, createLatestGuard, dropdownKey, formatCredits, searchQuery, shouldSearch } from "./course-helpers";
import { MiniInput } from "./mini-input";

/**
 * Code or Course title box with saved-course suggestions. Typing (not pasting, not programmatic fills) opens the
 * list after 2 characters, 250 ms after the last key. A suggestion fills Code, Title and Credits through onPick, and
 * the cursor moves to the Score box. No match: nothing is shown and the course is created when the scores are saved.
 */
export function CourseInput({
  field,
  label,
  value,
  onChange,
  onPick,
  onExactBlur,
  onPaste,
  focusAfterPick,
  highlight,
  disabled,
  error,
  hint,
  maxLength,
}: {
  field: "code" | "title";
  label: string;
  value: string;
  onChange: (v: string) => void;
  onPick: (course: CourseSuggestion) => void;
  /** Code box only: called when focus leaves it without a pick, to fill a still-empty title from an exact code. */
  onExactBlur?: () => void;
  onPaste?: (e: ClipboardEvent<HTMLInputElement>) => void;
  /** id of the Score input that gets the cursor after a pick. */
  focusAfterPick: string;
  highlight?: boolean;
  disabled?: boolean;
  error?: string;
  hint?: string;
  maxLength?: number;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<CourseSuggestion[]>([]);
  const [active, setActive] = useState(-1);
  const guard = useRef(createLatestGuard());
  const justPicked = useRef(false);

  // Below 2 characters the list is hidden even if an older answer is still held.
  const expanded = open && results.length > 0 && shouldSearch(field, value);

  // Debounced search. Every keystroke cancels the previous timer and request, and an answer that is not the
  // newest request is dropped, so a slow reply can never replace a newer list.
  useEffect(() => {
    if (!open || disabled) return;
    const g = guard.current;
    if (!shouldSearch(field, value)) {
      g.cancel();
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const id = g.begin();
      certificatesApi
        .searchCourses(searchQuery(field, value), controller.signal)
        .then((rows) => {
          if (!g.isCurrent(id)) return;
          setResults(rows);
          setActive(-1);
        })
        // Suggestions are a convenience: on a failure the list just stays closed and typing still works.
        .catch(() => g.isCurrent(id) && setResults([]));
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
      g.cancel();
    };
  }, [open, disabled, field, value]);

  const close = () => {
    setOpen(false);
    setResults([]);
    setActive(-1);
  };

  const pick = (course: CourseSuggestion) => {
    justPicked.current = true;
    close();
    onPick(course);
    document.getElementById(focusAfterPick)?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const key = dropdownKey(e.key, { open: expanded, count: results.length, active });
    if (key.preventDefault) e.preventDefault();
    if (key.action === "move") setActive(key.index);
    else if (key.action === "select") pick(results[key.index]);
    else if (key.action === "close") close();
  };

  const onInputBlur = () => {
    // Focus moved to Score because of a pick: the course is already filled.
    if (justPicked.current) {
      justPicked.current = false;
      return;
    }
    onExactBlur?.();
  };

  // Focus leaving the whole box (Tab, or a click anywhere outside) closes the list. A click on an option keeps focus
  // inside (see onMouseDown below), so it is not treated as leaving.
  const onWrapperBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close();
  };

  return (
    <div onBlur={onWrapperBlur} className="min-w-0">
      <MiniInput
        label={label}
        value={value}
        onChange={(v) => {
          onChange(v);
          setOpen(true);
        }}
        onPaste={onPaste}
        onBlur={onInputBlur}
        onKeyDown={onKeyDown}
        highlight={highlight}
        disabled={disabled}
        error={error}
        hint={hint}
        maxLength={maxLength}
        inputProps={{
          role: "combobox",
          "aria-expanded": expanded,
          "aria-controls": listId,
          "aria-autocomplete": "list",
          "aria-activedescendant": expanded && active >= 0 ? `${listId}-${active}` : undefined,
          autoComplete: "off",
        }}
      >
        {expanded && (
          <ul
            id={listId}
            role="listbox"
            aria-label="Saved courses"
            className="absolute left-0 top-full z-30 mt-1 max-h-72 w-max min-w-full max-w-[min(26rem,calc(100vw-3rem))] overflow-auto rounded-md border border-border bg-surface p-1 shadow-lg"
          >
            {results.map((c, i) => (
              <li
                key={c.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                // mouseDown (not click) with preventDefault keeps the focus in the input, so the blur handlers do not fire first.
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(c);
                }}
                onMouseEnter={() => setActive(i)}
                className={cn("grid cursor-pointer grid-cols-[5.5rem_minmax(0,1fr)_2rem] items-baseline gap-2 rounded px-2 py-1.5 text-sm", i === active ? "bg-surface-active" : "hover:bg-surface-hover")}
              >
                <span className="font-mono text-[13px] font-medium">{c.code}</span>
                <span className="truncate">{c.title}</span>
                <span className="text-right tabular-nums text-fg-muted">{formatCredits(c.credits)}</span>
              </li>
            ))}
          </ul>
        )}
      </MiniInput>
    </div>
  );
}
