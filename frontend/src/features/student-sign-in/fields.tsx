"use client";

import { useState, type ComponentProps } from "react";
import { Eye, EyeOff, Lock, User } from "@/components/icons";
import { GLASS_INPUT, usePublicLang } from "@/components/public";
import { IconButton, Input } from "@/components/ui";
import { cn } from "@/lib/cn";

type FieldProps = Omit<ComponentProps<typeof Input>, "id" | "className"> & { id: string };

/** A field on the glass card of SignInFrame. Text is 16px: iPhones zoom the page in on anything smaller. */
export function StudentField(props: FieldProps) {
  return (
    <Input
      leftIcon={User}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      required
      {...props}
      // scroll-mb: room for the next field and the button when the keyboard pushes the page up.
      className={cn(GLASS_INPUT, "student-input scroll-mb-40")}
    />
  );
}

/**
 * Password with a show / hide button. An empty one is a plain text box: staff and students sign in on the same
 * site, and a browser fills a saved staff login into any form that opens with a password box.
 */
export function StudentPasswordField({ value, ...props }: Omit<FieldProps, "rightSlot" | "type" | "value"> & { value: string }) {
  const { t } = usePublicLang();
  const [shown, setShown] = useState(false);
  return (
    <StudentField
      leftIcon={Lock}
      {...props}
      value={value}
      type={shown || !value ? "text" : "password"}
      rightSlot={
        <IconButton
          icon={shown ? EyeOff : Eye}
          label={shown ? t("Hide password", "លាក់ពាក្យសម្ងាត់") : t("Show password", "បង្ហាញពាក្យសម្ងាត់")}
          aria-pressed={shown}
          onPointerDown={(e) => e.preventDefault()} // the keyboard stays open
          onClick={() => setShown((v) => !v)}
          size="sm"
          className="text-fg-subtle"
        />
      }
    />
  );
}
