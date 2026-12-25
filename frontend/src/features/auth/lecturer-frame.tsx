import type { ReactNode } from "react";
import { GLASS_CARD } from "@/components/public";
import type { SignInRole } from "@/lib/auth/redirect";
import { cn } from "@/lib/cn";
import { RoleTabs } from "./role-tabs";

/**
 * Glass panel of the sign-in and first-password screens: the university on one side, the form on the other.
 * `role`: a sign-in page, with the tabs to the other two.
 */
export function LecturerFrame({ role, title, description, children }: { role?: SignInRole; title: string; description: string; children: ReactNode }) {
  return (
    <div data-accent="wu" className={cn(GLASS_CARD, "exam-rise grid w-full max-w-[440px] overflow-hidden p-0 lg:max-w-[920px] lg:grid-cols-[1fr_1.1fr]")}>
      <div className="flex flex-col items-center justify-center px-6 pt-9 text-center lg:border-r lg:border-white/50 lg:bg-white/25 lg:py-16 dark:lg:border-white/10 dark:lg:bg-white/[0.03]">
        <span className="grid size-24 place-items-center rounded-full bg-white shadow-[0_18px_40px_-18px_rgb(20_40_80/0.5)] ring-1 ring-black/5 lg:size-40">
          {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
          <img src="/logo_wu.webp" alt="Western University logo" className="h-[68px] w-auto lg:h-28" />
        </span>
        {/* Moul, the formal Khmer title face, as in the public pages' app bar. */}
        <p className="mt-4 font-[family-name:var(--font-moul)] text-base leading-[1.9] lg:mt-7 lg:text-xl">សាកលវិទ្យាល័យវេស្ទើន</p>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-fg-muted lg:text-sm">Western University</p>
      </div>

      <div className="px-6 pb-8 pt-6 sm:px-9 lg:flex lg:flex-col lg:justify-center lg:py-14">
        {role && <RoleTabs role={role} />}
        <div className="mb-6 text-center lg:text-left">
          <h1 className="text-2xl font-bold leading-tight tracking-tight lg:text-[1.75rem]">{title}</h1>
          <p className="mt-1.5 text-sm text-fg-muted">{description}</p>
        </div>
        {children}
      </div>
    </div>
  );
}
