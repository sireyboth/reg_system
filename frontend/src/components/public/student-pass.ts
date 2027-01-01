"use client";

import { useSyncExternalStore } from "react";

/**
 * Remembers on this phone that a student signed in with the ID card sign-in, which opens /home, and their campus,
 * which decides the office's Telegram number. No student ID, name or password is kept, and it opens nothing on the
 * server: the card has its own saved sign-in (portalSession), and the calendar and report ask for theirs. Kept until Sign out.
 */
export type StudentPass = { campus: string | null };

const KEY = "student-pass";
const listeners = new Set<() => void>();
/** Used when the browser keeps nothing (private mode): then it lasts until the page is closed. */
let memory: string | null = null;

function read(): string | null {
  try {
    return localStorage.getItem(KEY) ?? memory;
  } catch {
    return memory;
  }
}

function write(value: string | null) {
  memory = value;
  try {
    if (value) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
  } catch {
    /* memory has it */
  }
  listeners.forEach((l) => l());
}

export const studentPass = {
  save: (campus: string | null) => write(JSON.stringify({ campus } satisfies StudentPass)),
  clear: () => write(null),
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener); // signed in or out in another tab
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** The pass, null when nobody signed in on this phone, undefined until the phone's memory is read (the page is built ahead of time). */
export function useStudentPass(): StudentPass | null | undefined {
  const raw = useSyncExternalStore<string | null | undefined>(subscribe, read, () => undefined);
  if (!raw) return raw === undefined ? undefined : null;
  try {
    const value = JSON.parse(raw);
    return { campus: typeof value?.campus === "string" ? value.campus : null };
  } catch {
    return null;
  }
}
