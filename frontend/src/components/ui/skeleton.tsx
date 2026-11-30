import { Skeleton as ShadSkeleton } from "@/components/shadcn/skeleton";
import { cn } from "@/lib/cn";

/** Placeholder block with a soft shimmer. Size it with utility classes (h-4 w-32, size-10, …). */
export function Skeleton({ className }: { className?: string }) {
  return <ShadSkeleton aria-hidden="true" className={className} />;
}

export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("flex flex-col gap-2.5", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn("h-3.5", i === lines - 1 && lines > 1 ? "w-3/5" : "w-full")} />
      ))}
    </div>
  );
}

/** Generic route-level placeholder that mirrors PageHeader + content cards. Used by loading.tsx. */
export function PageSkeleton() {
  return (
    <div role="status" aria-label="Loading page" className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <Skeleton className="h-7 w-56" />
      <Skeleton className="mt-3 h-4 w-80 max-w-full" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="bento-tile p-5">
            <Skeleton className="h-4 w-28" />
            <SkeletonText className="mt-4" lines={3} />
          </div>
        ))}
      </div>
    </div>
  );
}
