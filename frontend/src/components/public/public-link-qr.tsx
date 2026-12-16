"use client";

import { useEffect, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import { Download, Printer, QrCode } from "@/components/icons";
import { Button, LoadingSpinner, Modal, useToast, type ButtonProps } from "@/components/ui";
import { publicUrl } from "./share-public-link";

type Props = {
  /** Path of the public page, e.g. "/exam-schedule/AB12CD". */
  path: string;
  /** Heading on the dialog and the printed poster, e.g. the exam period title. */
  title: string;
  /** Smaller line under the title on the poster, e.g. the term or campus. */
  subtitle?: string | null;
  /** Downloaded file name, without extension. */
  fileName: string;
  /** Big instruction under the QR on the poster, Khmer + English. */
  scanText?: { km: string; en: string };
  /** Optional warning shown in the dialog (e.g. "students can't see this yet"). */
  note?: ReactNode;
  label?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
};

// High error correction so a poster still scans when it is creased, taped over or photographed at an angle.
const QR_OPTIONS = { errorCorrectionLevel: "H", margin: 2, width: 1024, color: { dark: "#000000", light: "#ffffff" } } as const;

/** Staff-side "QR code" button: shows the public page's QR, downloads it as PNG, or prints a notice-board poster. */
const DEFAULT_SCAN_TEXT = { km: "ស្កេនដើម្បីបើកទំព័រ", en: "Scan to open the page" };

export function PublicLinkQr({ label = "QR code", variant = "secondary", size, ...dialog }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size={size} leftIcon={QrCode} onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && <QrDialog {...dialog} onClose={() => setOpen(false)} />}
    </>
  );
}

function QrDialog({ path, title, subtitle, fileName, note, scanText = DEFAULT_SCAN_TEXT, onClose }: Omit<Props, "label" | "variant" | "size"> & { onClose: () => void }) {
  const toast = useToast();
  const url = publicUrl(path);
  const [image, setImage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(url, QR_OPTIONS)
      .then((data) => !cancelled && setImage(data))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [url]);

  const download = () => {
    if (!image) return;
    const a = document.createElement("a");
    a.href = image;
    a.download = `${fileName}.png`;
    a.click();
  };

  const print = () => {
    if (!image) return;
    const win = window.open("", "_blank", "width=800,height=1000");
    if (!win) {
      toast.error("Could not open the print window", { description: "Allow pop-ups for this site and try again." });
      return;
    }
    win.document.write(posterHtml({ title, subtitle, url, image, scanText }));
    win.document.close();
    // Wait for the QR image to load, otherwise the print preview can come out blank.
    win.onload = () => {
      win.focus();
      win.print();
    };
  };

  return (
    <Modal
      open
      size="sm"
      title="Student QR code"
      description="Students scan it to open this page and look up their own result."
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" leftIcon={Download} onClick={download} disabled={!image}>
            Download PNG
          </Button>
          <Button leftIcon={Printer} onClick={print} disabled={!image}>
            Print poster
          </Button>
        </>
      }
    >
      <div className="flex flex-col items-center gap-4">
        {note && <p className="w-full rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-soft-fg">{note}</p>}
        <div className="flex aspect-square w-full max-w-[260px] items-center justify-center rounded-xl border border-border bg-white p-2">
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element -- a generated data URL, nothing for next/image to optimise.
            <img src={image} alt={`QR code for ${title}`} className="h-full w-full" />
          ) : failed ? (
            <p className="text-sm text-danger">Could not make the QR code.</p>
          ) : (
            <LoadingSpinner />
          )}
        </div>
        <div className="text-center">
          <p className="font-semibold">{title}</p>
          {subtitle && <p className="text-sm text-fg-muted">{subtitle}</p>}
          <p className="mt-1 break-all text-xs text-fg-muted">{url}</p>
        </div>
      </div>
    </Modal>
  );
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** A one-page A4 poster for notice boards. Khmer first, like the public pages. */
function posterHtml({ title, subtitle, url, image, scanText }: { title: string; subtitle?: string | null; url: string; image: string; scanText: { km: string; en: string } }): string {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 18mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Kantumruy Pro", "Khmer OS Battambang", system-ui, sans-serif; color: #0f172a; text-align: center; }
  .wrap { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: calc(297mm - 36mm); gap: 8mm; }
  h1 { font-size: 26pt; margin: 0; line-height: 1.3; }
  .sub { font-size: 15pt; color: #475569; margin: 2mm 0 0; }
  .km { font-size: 22pt; font-weight: 700; margin: 0; }
  .en { font-size: 15pt; color: #475569; margin: 1mm 0 0; }
  img { width: 120mm; height: 120mm; border: 1.5mm solid #0f172a; border-radius: 6mm; padding: 4mm; }
  .url { font-size: 11pt; color: #475569; word-break: break-all; }
</style></head>
<body><div class="wrap">
  <div><h1>${escapeHtml(title)}</h1>${subtitle ? `<p class="sub">${escapeHtml(subtitle)}</p>` : ""}</div>
  <img src="${image}" alt="">
  <div><p class="km">${escapeHtml(scanText.km)}</p><p class="en">${escapeHtml(scanText.en)}</p></div>
  <p class="url">${escapeHtml(url)}</p>
</div></body></html>`;
}
