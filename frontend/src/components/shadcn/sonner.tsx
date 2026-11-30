"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"
import {
  CircleCheck,
  CircleX,
  Info,
  LoaderCircle,
  TriangleExclamationPoint,
} from "@/components/icons"
import { useTheme } from "@/providers/theme-provider"

/** Sonner, themed by the app's ThemeProvider (shadcn's default uses next-themes). */
const Toaster = ({ ...props }: ToasterProps) => {
  const { resolvedTheme } = useTheme()

  return (
    <Sonner
      theme={resolvedTheme}
      className="toaster group"
      icons={{
        success: <CircleCheck className="size-[18px] text-success" />,
        info: <Info className="size-[18px] text-info" />,
        warning: <TriangleExclamationPoint className="size-[18px] text-warning" />,
        error: <CircleX className="size-[18px] text-danger" />,
        loading: <LoaderCircle className="spinner size-[18px]" />,
      }}
      style={
        {
          "--normal-bg": "var(--surface-raised)",
          "--normal-text": "var(--fg)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius-xl)",
          fontFamily: "inherit",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
