import { AuthGuard } from "@/components/layout/auth-guard";

/** Printable pages: signed-in only, but without the application shell (no sidebar or top bar). */
export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return <AuthGuard>{children}</AuthGuard>;
}
