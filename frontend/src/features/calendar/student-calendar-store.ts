"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api/errors";
import { calendarApi, type MyCalendar } from "./api";

/** Kept on the phone after signing in once: the key (dates only, see backend CalendarKey) and the chosen intake. */
type Saved = { key: string; code: string; intake?: number };
const STORAGE_KEY = "student-calendar";

const store = {
  load(): Saved | null {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    } catch {
      return null;
    }
  },
  save(value: Saved | null) {
    try {
      if (value) localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* private mode: the student signs in again next time */
    }
  },
};

/** Sign out from another page (the profile): the calendar asks again when it is opened. */
export const forgetStudentCalendar = () => store.save(null);

type State = { status: "loading" } | { status: "signed-out" } | { status: "error" } | { status: "ready"; data: MyCalendar };

/**
 * The calendar of the student who signed in on this phone. The dates are always read from the server, never
 * kept on the phone, so a date the office moved is right the next time the page opens.
 */
export function useStudentCalendar() {
  const [saved, setSavedState] = useState<Saved | null>(null);
  const [state, setState] = useState<State>({ status: "loading" });

  const setSaved = useCallback((value: Saved | null) => {
    store.save(value);
    setSavedState(value);
  }, []);

  const read = useCallback(async (value: Saved, signal?: AbortSignal) => {
    try {
      const data = await calendarApi.mineByKey(value.key, signal);
      if (!signal?.aborted) setState({ status: "ready", data });
    } catch (err) {
      if (signal?.aborted) return;
      if (err instanceof ApiError && err.status === 401) {
        store.save(null);
        setSavedState(null);
        setState({ status: "signed-out" });
      } else setState({ status: "error" });
    }
  }, []);

  useEffect(() => {
    const value = store.load();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the phone's saved sign-in once, after mount (localStorage is not available on the server)
    setSavedState(value);
    if (!value) {
      setState({ status: "signed-out" });
      return;
    }
    const controller = new AbortController();
    void read(value, controller.signal);
    return () => controller.abort();
  }, [read]);

  return {
    saved,
    state,
    signIn: async (code: string, password: string) => {
      const { key, ...data } = await calendarApi.mine(code, password);
      setSaved({ key, code });
      setState({ status: "ready", data });
    },
    signOut: () => {
      setSaved(null);
      setState({ status: "signed-out" });
    },
    /** After the password was changed: the old key no longer works. */
    renew: (code: string, key: string) => {
      const value = { key, code, intake: saved?.code === code ? saved.intake : undefined };
      setSaved(value);
      void read(value);
    },
    chooseIntake: (intake: number) => saved && setSaved({ ...saved, intake }),
    retry: () => {
      if (!saved) return;
      setState({ status: "loading" });
      void read(saved);
    },
  };
}
