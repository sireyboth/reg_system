import { PublicShell } from "@/components/public";

/** Pages anyone can open without signing in (no auth guard, no application shell). */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <PublicShell>{children}</PublicShell>;
}
