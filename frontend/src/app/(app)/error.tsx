"use client";

import { RouteError } from "@/components/layout/route-error";

/** Catches rendering errors in any authenticated page while keeping the shell (sidebar, top bar) usable. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      description="An unexpected error occurred. You can try again, or use the navigation to continue working."
    />
  );
}
