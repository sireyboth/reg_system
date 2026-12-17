import { GuestGuard } from "@/components/layout/auth-guard";
import { KbachBackdrop } from "@/components/public/kbach-backdrop";

/** Public authentication pages. Signed-in users are redirected away. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <GuestGuard>
      {/* isolate: the backdrop sits at z-index -1, which must stay inside this wrapper rather than
          drop behind the page's own background. */}
      <div className="relative isolate">
        <KbachBackdrop />
        <main className="flex min-h-dvh items-center justify-center px-4 py-10">{children}</main>
      </div>
    </GuestGuard>
  );
}
