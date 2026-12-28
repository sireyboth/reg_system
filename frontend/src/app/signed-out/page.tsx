import type { Metadata } from "next";
import { KbachBackdrop } from "@/components/public/kbach-backdrop";
import { SignedOutView } from "@/features/auth/signed-out-view";

export const metadata: Metadata = { title: "Signed out" };

/** Where Log out / Leave ends. Outside the (auth) pages on purpose: those show a sign-in form. */
export default function SignedOutPage() {
  return (
    <div className="relative isolate">
      <KbachBackdrop />
      <main className="flex min-h-dvh items-center justify-center px-4 py-10">
        <SignedOutView />
      </main>
    </div>
  );
}
