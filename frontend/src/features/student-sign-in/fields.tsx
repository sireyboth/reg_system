"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { CircleExclamationPoint, Eye, EyeOff } from "@/components/icons";
import { usePublicLang } from "@/components/public";
import { cn } from "@/lib/cn";

type FieldProps = Omit<ComponentProps<"input">, "id" | "className"> & { id: string; label: string; hint?: string; error?: string; action?: ReactNode };

/** A large field with its name inside the box, as in a phone app. Text is 17px: iPhones zoom the page in on anything under 16px. */
export function StudentField({ id, label, hint, error, action, ...input }: FieldProps) {
  const note = error ?? hint;
  return (
    <div>
      <div
        className={cn(
          "relative rounded-2xl border-[1.5px] bg-(--st-field) transition-[border-color,box-shadow,background-color] duration-200",
          error
            ? "border-danger focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--danger)_18%,transparent)]"
            : "border-(--st-field-line) focus-within:border-(--st-link) focus-within:bg-bg focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--st-link)_18%,transparent)]",
        )}
      >
        <label htmlFor={id} className={cn("pointer-events-none absolute top-[7px] left-4 text-[13px] leading-[1.7] font-semibold", error ? "text-danger" : "text-fg-muted")}>
          {label}
        </label>
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={note ? `${id}-note` : undefined}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          {...input}
          // scroll-mb: room for the next field and the button when the keyboard pushes the page up.
          className={cn("student-input block h-16 w-full scroll-mb-40 rounded-[14px] bg-transparent pt-6 pl-4 text-[17px] font-semibold text-fg outline-none placeholder:font-normal placeholder:text-fg-subtle", action ? "pr-14" : "pr-4")}
        />
        {action && <div className="absolute inset-y-0 right-1.5 flex items-center">{action}</div>}
      </div>
      {note && (
        <p id={`${id}-note`} role={error ? "alert" : undefined} className={cn("mt-1.5 flex items-start gap-1.5 px-1 text-sm leading-[1.7]", error ? "font-semibold text-danger" : "text-fg-muted")}>
          {error && <CircleExclamationPoint size={16} className="mt-1 shrink-0" aria-hidden="true" />}
          {note}
        </p>
      )}
    </div>
  );
}

/**
 * Password with a show / hide button. An empty one is a plain text box: staff and students sign in on the same
 * site, and a browser fills a saved staff login into any form that opens with a password box.
 */
export function StudentPasswordField({ value, ...props }: Omit<FieldProps, "action" | "type" | "value"> & { value: string }) {
  const { t } = usePublicLang();
  const [shown, setShown] = useState(false);
  const Glyph = shown ? EyeOff : Eye;
  return (
    <StudentField
      {...props}
      value={value}
      type={shown || !value ? "text" : "password"}
      action={
        <button
          type="button"
          aria-label={shown ? t("Hide password", "លាក់ពាក្យសម្ងាត់") : t("Show password", "បង្ហាញពាក្យសម្ងាត់")}
          aria-pressed={shown}
          onPointerDown={(e) => e.preventDefault()} // the keyboard stays open
          onClick={() => setShown((v) => !v)}
          className="grid size-12 place-items-center rounded-xl text-fg-muted transition-colors hover:text-fg active:bg-surface-hover"
        >
          <Glyph size={22} aria-hidden="true" />
        </button>
      }
    />
  );
}
