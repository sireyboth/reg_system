"use client";

import { useEffect } from "react";
import { reportError } from "@/lib/report-error";

/**
 * Last line of defence: replaces the root layout when it crashes. It renders its own <html>/<body>
 * and does not get globals.css, fonts or providers, so everything it needs is inline here.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    reportError(error, "global");
  }, [error]);

  return (
    <html lang="en">
      <body>
        <title>Something went wrong · Registrar Office</title>
        <style>{css}</style>
        <main className="ge">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-registrar-loader.webp" alt="Registrar Office" width={88} height={88} />
          <h1>Something went wrong</h1>
          <p className="kh">មានបញ្ហាបច្ចេកទេស</p>
          <p>The application hit an unexpected error. Please try again, or reload the page.</p>
          <div className="actions">
            <button type="button" onClick={() => retry()}>
              Try again
            </button>
            <button type="button" className="ghost" onClick={() => window.location.reload()}>
              Reload page
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}

const css = `
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", "Khmer OS", sans-serif; background: #fafafa; color: #18181b; }
  .ge { min-height: 100dvh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px; text-align: center; }
  .ge img { border-radius: 9999px; box-shadow: 0 10px 28px -12px rgb(23 37 84 / .55); margin-bottom: 8px; }
  .ge h1 { margin: 0; font-size: 20px; font-weight: 600; }
  .ge p { margin: 0; max-width: 420px; font-size: 14px; color: #52525b; }
  .ge .kh { font-size: 15px; color: #1e3a8a; }
  .actions { display: flex; gap: 8px; margin-top: 12px; }
  .ge button { font: inherit; font-size: 14px; font-weight: 500; padding: 9px 16px; border-radius: 8px; border: 1px solid #1e3a8a; background: #1e3a8a; color: #fff; cursor: pointer; }
  .ge button.ghost { background: transparent; color: #1e3a8a; }
  .ge button:focus-visible { outline: 2px solid #1e3a8a; outline-offset: 2px; }
  @media (prefers-color-scheme: dark) {
    body { background: #0b0b0b; color: #fafafa; }
    .ge p { color: #a1a1aa; }
    .ge .kh { color: #93c5fd; }
    .ge button { background: #3b5bdb; border-color: #3b5bdb; }
    .ge button.ghost { background: transparent; color: #93c5fd; border-color: #3f3f46; }
  }
`;
