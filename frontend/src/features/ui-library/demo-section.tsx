import type { ReactNode } from "react";
import { Card } from "@/components/ui";

/** Layout helper for the UI Library reference pages only. */
export function DemoSection({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card title={title} description={description} className={className}>
      {children}
    </Card>
  );
}

export function DemoRow({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3">{children}</div>;
}
