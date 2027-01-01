"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { getBreadcrumbs } from "@/config/navigation";
import { useAuth } from "@/providers/auth-provider";

/** True when the top bar already says this page title. On a phone the page then does not say it a second time. */
export function useTitleInBar(title: ReactNode): boolean {
  // The signed-in person matters: a lecturer reads another name for the same page.
  const { user } = useAuth();
  const last = getBreadcrumbs(usePathname(), user).at(-1)?.label;
  return typeof title === "string" && title.toLowerCase() === last?.toLowerCase();
}
