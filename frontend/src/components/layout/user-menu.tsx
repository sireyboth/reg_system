"use client";

import { useRouter } from "next/navigation";
import { LogOut, Settings } from "@/components/icons";
import { Avatar } from "@/components/ui/avatar";
import { Dropdown } from "@/components/ui/dropdown";
import { useAuth } from "@/providers/auth-provider";
import { useShell } from "./shell-context";

export function UserMenu() {
  const { user, can } = useAuth();
  const { requestLogout } = useShell();
  const router = useRouter();
  if (!user) return null;

  return (
    <Dropdown
      align="end"
      header={
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-fg">{user.name}</p>
          <p className="truncate text-xs text-fg-muted">{user.email}</p>
          {!!user.roles?.length && (
            <p className="mt-1 truncate text-xs text-fg-muted">{user.roles.map((r) => r.name).join(", ")}</p>
          )}
        </div>
      }
      items={[
        ...(can("settings.view")
          ? [
              { id: "settings", label: "Settings", icon: Settings, onSelect: () => router.push("/settings") },
              { type: "separator" as const, id: "sep" },
            ]
          : []),
        { id: "logout", label: "Log out", icon: LogOut, danger: true, onSelect: requestLogout },
      ]}
      trigger={(props) => (
        <button
          {...props}
          type="button"
          aria-label={`Account menu for ${user.name}`}
          className="pressable relative ml-1 flex rounded-full focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]"
        >
          <Avatar name={user.name} src={user.avatarUrl} size="sm" />
          <span
            aria-hidden="true"
            className="absolute -bottom-px -right-px size-2.5 rounded-full border-2 border-surface bg-success"
          />
        </button>
      )}
    />
  );
}
