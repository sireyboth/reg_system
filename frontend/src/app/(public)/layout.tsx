/** Pages anyone can open without signing in (no auth guard, no application shell). */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center px-4 py-10">{children}</main>;
}
