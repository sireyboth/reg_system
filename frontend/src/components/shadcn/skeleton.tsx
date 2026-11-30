import { cn } from "@/lib/utils"

/** Uses the app's shimmer (`.skeleton` in globals.css) instead of shadcn's pulse. */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("skeleton rounded-md", className)}
      {...props}
    />
  )
}

export { Skeleton }
