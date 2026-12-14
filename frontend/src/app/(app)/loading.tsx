import { PageLoader } from "@/components/ui/loading-spinner";

/** Shown in the content area (sidebar and top bar stay) while a page's code and data load. */
export default function Loading() {
  return <PageLoader label="Loading page…" />;
}
