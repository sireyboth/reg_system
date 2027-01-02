"use client";

import { useEffect, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/cn";

/*
 * Khmer / English for the public student pages. Small on purpose: no translation files, each text is
 * written in both languages where it is used, so a page reads top to bottom:
 *
 *   const { t, lang } = usePublicLang();
 *   <p>{t("Room", "បន្ទប់")}</p>
 *
 * Khmer is the default. The student's choice is kept on their phone (localStorage), and API calls
 * send it as Accept-Language (publicLangHeaders) so the server's messages match.
 */

export type PublicLang = "km" | "en";

const STORAGE_KEY = "public-lang";
const DEFAULT_LANG: PublicLang = "km";
const listeners = new Set<() => void>();

function read(): PublicLang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === "en" || saved === "km" ? saved : DEFAULT_LANG;
  } catch {
    return DEFAULT_LANG;
  }
}

/** Current language outside React (API calls). */
export function getPublicLang(): PublicLang {
  return typeof window === "undefined" ? DEFAULT_LANG : read();
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void> };
};

/**
 * Switches language with a soft cross-fade of the page (View Transitions API; see "LANGUAGE SWITCH"
 * in globals.css). The app bar stays still so the switch's sliding thumb is seen. Browsers without
 * the API, and people who prefer reduced motion, get an instant switch.
 */
export function setPublicLang(lang: PublicLang) {
  if (lang === read()) return;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* private mode: the choice just is not remembered */
  }
  const notify = () => listeners.forEach((l) => l());

  const doc = document as ViewTransitionDocument;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!doc.startViewTransition || reduceMotion) {
    notify();
    return;
  }
  const root = document.documentElement;
  root.setAttribute("data-lang-transition", "");
  // flushSync: the new language must be on screen when the browser takes the "after" snapshot.
  const transition = doc.startViewTransition(() => flushSync(notify));
  transition.finished.finally(() => root.removeAttribute("data-lang-transition"));
}

/** Pass as `headers` on public API calls so validation messages come back in the same language. */
export function publicLangHeaders(): Record<string, string> {
  return { "Accept-Language": getPublicLang() };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key === STORAGE_KEY && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function usePublicLang() {
  const lang = useSyncExternalStore(subscribe, read, () => DEFAULT_LANG);
  return {
    lang,
    km: lang === "km",
    setLang: setPublicLang,
    /** The text in the current language. */
    t: (en: string, km: string) => (lang === "km" ? km : en),
  };
}

/** Text in the current language, for server components that cannot call the hook: <T en="…" km="…" />. */
export function T({ en, km }: { en: string; km: string }) {
  return usePublicLang().t(en, km);
}

/** Keeps <html lang> in step with the chosen language, for screen readers and fonts. */
function useHtmlLang(lang: PublicLang) {
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
}

/** One round button that shows the other language: tap to switch (app bar of the student pages). */
export function PublicLanguageButton({ className }: { className?: string }) {
  const { km, lang, setLang } = usePublicLang();
  useHtmlLang(lang);
  return (
    <button type="button" lang={km ? "en" : "km"} aria-label={km ? "Switch to English" : "ប្តូរទៅភាសាខ្មែរ"} onClick={() => setLang(km ? "en" : "km")} className={className}>
      {km ? "EN" : "ខ្មែរ"}
    </button>
  );
}

/** "ខ្មែរ | EN" switch for the app bar. */
export function PublicLanguageToggle() {
  const { lang, setLang } = usePublicLang();
  useHtmlLang(lang);

  return (
    <div role="group" aria-label="Language / ភាសា" className="relative grid grid-cols-2 rounded-full border border-border bg-surface/70 p-0.5">
      {/* Sliding thumb: moves under the chosen language (two equal columns, so one column = 100%). */}
      <span
        aria-hidden="true"
        className={cn(
          "exam-active public-lang-thumb absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full",
          lang === "en" && "translate-x-full",
        )}
      />
      {(
        [
          ["km", "ខ្មែរ"],
          ["en", "EN"],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          lang={value}
          aria-pressed={lang === value}
          onClick={() => setLang(value)}
          className={cn(
            "relative h-8 min-w-12 rounded-full px-3 text-sm font-semibold transition-colors duration-300",
            lang === value ? "text-[#fbf8f1]" : "text-fg-muted hover:text-fg",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
