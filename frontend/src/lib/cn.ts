import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Joins class names and resolves Tailwind conflicts (the last one wins), so a `className` passed to
 * a component can override its defaults. This is the `cn` helper shadcn/ui and Magic UI expect.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
