import { GuestGuard } from "@/components/layout/auth-guard";

/** Public authentication pages. Signed-in users are redirected away. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <GuestGuard>
      <div className="auth-backdrop" aria-hidden="true" />
      <main className="relative isolate z-[1] flex min-h-dvh items-center justify-center px-4 py-10">{children}</main>
    </GuestGuard>
  );
}
