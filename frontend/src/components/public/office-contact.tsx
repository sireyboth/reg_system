import { Send } from "@/components/icons";
import { cn } from "@/lib/cn";

/** The Registrar's Office's Telegram (by phone number): t.me/+<phone> opens the chat in the app or in Telegram Web. */
export const OFFICE_TELEGRAM = {
  display: "096 8000 113",
  url: "https://t.me/+855968000113",
};

/** Button that opens a Telegram chat with the Registrar's Office. */
export function OfficeTelegramLink({ compact = false }: { compact?: boolean }) {
  return (
    <a
      href={OFFICE_TELEGRAM.url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "inline-flex items-center gap-2 rounded-full border border-border bg-surface font-semibold text-fg tabular-nums shadow-xs",
        "transition-[transform,box-shadow,background-color] duration-200 ease-out hover:-translate-y-px hover:bg-surface-hover hover:shadow-md active:translate-y-0",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-bg",
        compact ? "py-1 pr-3 pl-1 text-xs" : "py-1.5 pr-4 pl-1.5 text-sm",
      )}
    >
      {/* Telegram's blue, so students recognise where the button takes them. */}
      <span className={cn("grid place-items-center rounded-full bg-[#229ED9] text-white", compact ? "size-6" : "size-7")}>
        <Send size={compact ? 12 : 14} aria-hidden="true" className="-translate-x-px" />
      </span>
      <span>
        Telegram <span className="text-fg-subtle">·</span> {OFFICE_TELEGRAM.display}
      </span>
    </a>
  );
}

/** Who to ask for help. The office's name is always in both languages, whatever the page language is. */
export function OfficeContact({ className }: { className?: string }) {
  return (
    <div className={cn("flex flex-col items-center gap-2.5 text-center", className)}>
      <p className="flex flex-wrap items-baseline justify-center gap-x-2 text-sm font-semibold">
        <span className="uppercase tracking-wide">Registrar&apos;s Office</span>
        <span lang="km" className="leading-[1.8]">ការិយាល័យសិក្សា</span>
      </p>
      <OfficeTelegramLink />
    </div>
  );
}
