"use client";

import { Icon, TriangleExclamationPoint } from "@/components/icons";
import { useAuth } from "@/providers/auth-provider";

/** Impossible to miss reminder that mock auth is active. Never rendered in production builds. */
export function DevAuthBanner() {
  const { mode } = useAuth();
  if (mode !== "mock") return null;
  return (
    <div role="note" className="flex items-center justify-center gap-2 bg-warning-soft px-4 py-1.5 text-center text-xs font-medium text-warning-soft-fg">
      <Icon icon={TriangleExclamationPoint} size={14} />
      <span>
        Development mock authentication is active. It is not connected to the backend and provides no security.
      </span>
    </div>
  );
}
