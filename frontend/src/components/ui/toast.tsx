"use client";

import type { ReactNode } from "react";
import { toast as sonner } from "sonner";
import { Toaster } from "@/components/shadcn/sonner";

type ToastTone = "success" | "error" | "warning" | "info";

type ToastOptions = {
  description?: ReactNode;
  /** ms; 0 keeps the toast until dismissed. Errors default to longer than other tones. */
  duration?: number;
  action?: { label: string; onClick: () => void };
  /** Reusing an id replaces that toast instead of stacking another one (repeated errors). */
  id?: ToastId;
};

type ToastId = string | number;

type ToastApi = {
  success: (title: ReactNode, options?: ToastOptions) => ToastId;
  error: (title: ReactNode, options?: ToastOptions) => ToastId;
  warning: (title: ReactNode, options?: ToastOptions) => ToastId;
  info: (title: ReactNode, options?: ToastOptions) => ToastId;
  dismiss: (id: ToastId) => void;
};

const DEFAULT_DURATION: Record<ToastTone, number> = { success: 4000, info: 5000, warning: 6000, error: 7000 };

function show(tone: ToastTone, title: ReactNode, { description, duration, action, id }: ToastOptions = {}) {
  const ms = duration ?? DEFAULT_DURATION[tone];
  return sonner[tone](title, {
    id,
    description,
    duration: ms === 0 ? Infinity : ms,
    action: action ? { label: action.label, onClick: action.onClick } : undefined,
  });
}

/** Stable API object: sonner's `toast` is a module singleton, so no context is needed. */
const api: ToastApi = {
  success: (title, options) => show("success", title, options),
  error: (title, options) => show("error", title, options),
  warning: (title, options) => show("warning", title, options),
  info: (title, options) => show("info", title, options),
  dismiss: (id) => sonner.dismiss(id),
};

/**
 * Renders shadcn/ui's Sonner toaster. Toasts pause while hovered, stack (max 4 visible), can be
 * swiped away, and errors are announced assertively.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      {/* Top centre: where staff look after an action. At the bottom right they were easy to miss. */}
      <Toaster position="top-center" visibleToasts={4} closeButton />
    </>
  );
}

export function useToast(): ToastApi {
  return api;
}
