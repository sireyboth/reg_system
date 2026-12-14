"use client";

import { RouteError } from "@/components/layout/route-error";

/** Public lookup pages (ID card, exam schedule, photo upload). */
export default function PublicError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="Something went wrong · មានបញ្ហាបច្ចេកទេស"
      description="Please try again in a moment. · សូមព្យាយាមម្តងទៀតបន្តិចក្រោយ។"
    />
  );
}
