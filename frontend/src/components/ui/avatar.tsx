"use client";

import { Avatar as ShadAvatar, AvatarFallback, AvatarImage } from "@/components/shadcn/avatar";
import { cn } from "@/lib/cn";

export type AvatarProps = {
  name: string;
  src?: string | null;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
};

const sizes = {
  xs: "size-6 text-[10px]",
  sm: "size-8 text-xs",
  md: "size-10 text-sm",
  lg: "size-14 text-lg",
};

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = Array.from(parts[0])[0] ?? "";
  const last = parts.length > 1 ? (Array.from(parts[parts.length - 1])[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/**
 * shadcn/ui (Radix) Avatar: shows the image once it has loaded, otherwise initials.
 * The name is always the accessible label.
 */
export function Avatar({ name, src, size = "sm", className }: AvatarProps) {
  return (
    <ShadAvatar role="img" aria-label={name} className={cn(sizes[size], className)}>
      {/* Avatars can come from arbitrary backend storage URLs, so a plain image is used rather than next/image. */}
      {src && <AvatarImage src={src} alt="" className="object-cover" />}
      <AvatarFallback aria-hidden="true">{getInitials(name)}</AvatarFallback>
    </ShadAvatar>
  );
}
