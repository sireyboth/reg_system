"use client";

import { RouteError } from "@/components/layout/route-error";

export default function PrintError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      fullScreen
      title="This document could not be prepared"
      home={{ href: "/", label: "Back to dashboard" }}
    />
  );
}
