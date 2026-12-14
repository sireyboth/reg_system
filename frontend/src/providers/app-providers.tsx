"use client";

import type { ReactNode } from "react";
import { GlobalErrorListener } from "@/components/layout/global-error-listener";
import { TooltipProvider } from "@/components/shadcn/tooltip";
import { ToastProvider } from "@/components/ui/toast";
import { AuthProvider } from "./auth-provider";
import { ThemeProvider } from "./theme-provider";

/** Global client providers. Order matters: auth UI uses toasts, everything uses the theme. */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      {/* One provider for every Radix tooltip: moving between triggers skips the delay. */}
      <TooltipProvider delayDuration={350} skipDelayDuration={300}>
        <ToastProvider>
          <GlobalErrorListener />
          <AuthProvider>{children}</AuthProvider>
        </ToastProvider>
      </TooltipProvider>
    </ThemeProvider>
  );
}
