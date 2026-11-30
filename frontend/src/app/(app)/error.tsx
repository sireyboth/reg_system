"use client";

import { useEffect } from "react";
import { ErrorState, PageContainer } from "@/components/ui";

/** Catches rendering errors in any authenticated page while keeping the shell (sidebar, top bar) usable. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    // Hook an error reporting service in here.
    console.error(error);
  }, [error]);

  return (
    <PageContainer>
      <ErrorState
        title="This page failed to load"
        description="An unexpected error occurred. You can try again, or use the navigation to continue working."
        onRetry={retry}
      />
    </PageContainer>
  );
}
