"use client";

import { useState } from "react";
import { Eye, EyeOff } from "@/components/icons";
import { IconButton } from "./icon-button";
import { Input, type InputProps } from "./input";

export type PasswordInputProps = Omit<InputProps, "type" | "rightSlot">;

export function PasswordInput({ autoComplete = "current-password", ...props }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <Input
      {...props}
      type={visible ? "text" : "password"}
      autoComplete={autoComplete}
      spellCheck={false}
      rightSlot={
        <IconButton
          icon={visible ? EyeOff : Eye}
          label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          size="sm"
          className="text-fg-subtle"
          onClick={() => setVisible((v) => !v)}
        />
      }
    />
  );
}
