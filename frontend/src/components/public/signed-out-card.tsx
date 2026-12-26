"use client";

import { CircleCheck } from "@/components/icons";
import { Button } from "@/components/ui";
import { usePublicLang } from "./public-language";
import { PublicStatus } from "./public-status";

/** Shown when a student leaves a portal: they are done, instead of the sign-in form again. */
export function SignedOutCard({ onSignIn }: { onSignIn: () => void }) {
  const { t } = usePublicLang();
  return (
    <PublicStatus
      icon={CircleCheck}
      title={t("You are signed out", "អ្នកបានចាកចេញរួចហើយ")}
      description={t("You can close this page now.", "អ្នកអាចបិទទំព័រនេះបាន។")}
      action={
        <Button type="button" variant="outline" size="lg" className="h-12 rounded-2xl px-6" onClick={onSignIn}>
          {t("Sign in again", "ចូលម្តងទៀត")}
        </Button>
      }
    />
  );
}
