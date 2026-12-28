"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, KeyRound, LogOut, Settings } from "@/components/icons";
import { Avatar } from "@/components/ui/avatar";
import { Dropdown } from "@/components/ui/dropdown";
import { ChangePasswordModal } from "@/features/auth/change-password";
import { LecturerPhotoModal } from "@/features/auth/lecturer-photo";
import { useAuth } from "@/providers/auth-provider";
import { useShell } from "./shell-context";

export function UserMenu() {
  const { user, can } = useAuth();
  const { requestLogout } = useShell();
  const router = useRouter();
  const [changing, setChanging] = useState(false);
  const [photo, setPhoto] = useState(false);
  if (!user) return null;

  return (
    <>
      <Dropdown
        align="end"
        header={
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-fg">{user.name}</p>
            {/* A lecturer account has a made-up email: nothing to show. */}
            {!user.is_lecturer && <p className="truncate text-xs text-fg-muted">{user.email}</p>}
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
          ...(user.is_lecturer
            ? [
                { id: "photo", label: "My photo", icon: Camera, onSelect: () => setPhoto(true) },
                { id: "password", label: "Change password", icon: KeyRound, onSelect: () => setChanging(true) },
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
      {changing && <ChangePasswordModal onClose={() => setChanging(false)} />}
      {photo && <LecturerPhotoModal onClose={() => setPhoto(false)} />}
    </>
  );
}
