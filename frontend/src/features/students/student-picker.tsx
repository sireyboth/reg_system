"use client";

import { useId, useState } from "react";
import { GraduationCap, Icon, Search, X } from "@/components/icons";
import { Avatar, Button, LoadingSpinner } from "@/components/ui";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useRequest } from "@/hooks/use-request";
import { api } from "@/lib/api";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";

/** Just enough to recognise a student (GET /student-picker, Retake & Add Subject, Student's Problem). */
export type StudentBrief = {
  id: number;
  student_code: string;
  name_en: string;
  name_kh: string | null;
  major?: string | null;
  batch?: string | null;
};

const searchStudents = (search: string, signal: AbortSignal) =>
  api.get<{ data: StudentBrief[] }>("/student-picker", { query: { search }, signal }).then((r) => r.data);

/** "Computer Science · B23". */
export function studentMeta(s: Pick<StudentBrief, "major" | "batch">) {
  return [s.major, s.batch].filter(Boolean).join(" · ");
}

/** Name, ID, major and batch in one line: used in lists and in the picker. */
export function StudentLine({ student, size = "md" }: { student: StudentBrief; size?: "sm" | "md" }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar name={student.name_en} size="sm" />
      <div className="min-w-0">
        <p className={cn("truncate font-medium", size === "sm" && "text-sm")}>
          {student.name_en}
          {student.name_kh && <span className="ml-2 font-normal text-fg-muted">{student.name_kh}</span>}
        </p>
        <p className="truncate text-xs text-fg-muted">
          <span className="font-mono tabular-nums">{student.student_code}</span>
          {studentMeta(student) && ` · ${studentMeta(student)}`}
        </p>
      </div>
    </div>
  );
}

/**
 * Type a student ID or name, pick from the matches. Searches the server (students of the user's
 * campuses only), so it works with thousands of students where a dropdown would not.
 */
export function StudentPicker({
  value,
  onChange,
  label = "Student",
  error,
  disabled,
}: {
  value: StudentBrief | null;
  onChange: (student: StudentBrief | null) => void;
  label?: string;
  error?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const search = useDebouncedValue(text.trim(), 300);
  const enabled = !value && search.length >= 2;
  const results = useRequest((signal) => searchStudents(search, signal), search, { enabled });

  if (value) {
    return (
      <div>
        <p className="mb-1.5 text-sm font-medium">{label}</p>
        <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/5 p-3">
          <StudentLine student={value} />
          {!disabled && (
            <Button variant="ghost" size="sm" leftIcon={X} onClick={() => onChange(null)}>
              Change
            </Button>
          )}
        </div>
      </div>
    );
  }

  const list = enabled ? results.data : undefined;

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label} <span className="text-danger">*</span>
      </label>
      <div className="relative">
        <Icon icon={Search} size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-subtle" />
        <input
          id={id}
          autoFocus
          autoComplete="off"
          value={text}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type a student ID or name…"
          aria-invalid={error ? true : undefined}
          className="h-10 w-full rounded-lg border border-border bg-[var(--input-bg)] pr-9 pl-9 text-sm shadow-sm outline-none transition-[border-color,box-shadow] placeholder:text-fg-subtle hover:border-border-strong focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/25 aria-invalid:border-destructive"
        />
        {enabled && results.loading && <LoadingSpinner size={16} className="absolute top-1/2 right-3 -translate-y-1/2" />}
      </div>
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}

      <div className="mt-2 overflow-hidden rounded-xl border border-border">
        {!enabled && (
          <p className="flex items-center gap-2 px-3 py-4 text-sm text-fg-muted">
            <Icon icon={GraduationCap} size={16} />
            Type at least 2 characters to find a student.
          </p>
        )}
        {enabled && !!results.error && <p className="px-3 py-4 text-sm text-danger">{getErrorMessage(results.error)}</p>}
        {enabled && list?.length === 0 && !results.loading && (
          <p className="px-3 py-4 text-sm text-fg-muted">No student matches “{search}”.</p>
        )}
        {list && list.length > 0 && (
          <ul className="max-h-64 divide-y divide-border overflow-y-auto" aria-label="Matching students">
            {list.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => onChange(s)}
                  className="w-full px-3 py-2.5 text-left transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none"
                >
                  <StudentLine student={s} size="sm" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
