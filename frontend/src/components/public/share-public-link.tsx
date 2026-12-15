"use client";

import { Copy, ExternalLink } from "@/components/icons";
import { Button, useToast, type ButtonProps } from "@/components/ui";

/** Full address of a public page (e.g. "/exam-schedule"), to send to students. */
export function publicUrl(path: string): string {
  return typeof window === "undefined" ? path : `${window.location.origin}${path}`;
}

type Props = {
  /** Path of the public page, e.g. "/exam-schedule". */
  path: string;
  copyLabel?: string;
  openLabel?: string;
  /** Toast text after copying: who should receive the link and why. */
  copiedDescription?: string;
  size?: ButtonProps["size"];
  /** Hide the "open" button and show only "copy". */
  copyOnly?: boolean;
  copyVariant?: ButtonProps["variant"];
  openVariant?: ButtonProps["variant"];
};

/** Staff-side "Copy link" + "Open page" buttons for a public student page. */
export function SharePublicLink({
  path,
  copyLabel = "Copy link",
  openLabel = "Open page",
  copiedDescription = "Send it to students.",
  size,
  copyOnly = false,
  copyVariant = "outline",
  openVariant = "outline",
}: Props) {
  const toast = useToast();

  const copy = async () => {
    const url = publicUrl(path);
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied", { description: copiedDescription });
    } catch {
      toast.error("Could not copy", { description: url });
    }
  };

  return (
    <>
      <Button variant={copyVariant} size={size} leftIcon={Copy} onClick={() => void copy()}>
        {copyLabel}
      </Button>
      {!copyOnly && (
        <Button variant={openVariant} size={size} leftIcon={ExternalLink} onClick={() => window.open(path, "_blank", "noopener")}>
          {openLabel}
        </Button>
      )}
    </>
  );
}
