"use client";

import { usePublicLang } from "@/components/public/public-language";
import { ConfirmationDialog } from "@/components/ui";

/** Asked before signing out: opening the profile after signing in again uses up one of the 3 ID card sign-ins. */
export function SignOutDialog({ open, onClose, onSignOut }: { open: boolean; onClose: () => void; onSignOut: () => void }) {
  const { t } = usePublicLang();
  return (
    <ConfirmationDialog
      open={open}
      onClose={onClose}
      onConfirm={onSignOut}
      title={t("Sign out?", "ចាកចេញ?")}
      description={t("To open the home page and the profile again, the student must sign in.", "ដើម្បីបើកទំព័រដើម និងប្រវត្តិរូបម្តងទៀត និស្សិតត្រូវចូលប្រើម្តងទៀត។")}
      confirmLabel={t("Sign out", "ចាកចេញ")}
      cancelLabel={t("Cancel", "បោះបង់")}
      tone="danger"
    />
  );
}
