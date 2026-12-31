"use client";

import { RouteError } from "@/components/layout/route-error";

export default function StudentPagesError({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError error={error} retry={retry} title="មានបញ្ហាបច្ចេកទេស · Something went wrong" description="សូមព្យាយាមម្តងទៀតបន្តិចក្រោយ។ · Please try again in a moment." />;
}
