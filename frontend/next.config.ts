import type { NextConfig } from "next";

/**
 * Laravel origin that /backend/* is proxied to (server-side only, read when Next starts/builds).
 * With it set, point NEXT_PUBLIC_API_URL at https://<this-site>/backend/api so the session cookie
 * stays first-party. Unset (local dev): no proxy, the browser talks to NEXT_PUBLIC_API_URL directly.
 */
const backendProxyUrl = process.env.BACKEND_PROXY_URL?.trim().replace(/\/+$/, "");

/**
 * Sent with every page. They stop other websites from showing ours inside a hidden frame (to steal clicks
 * or passwords), from guessing file types, and from receiving our links, which can hold secret tokens.
 * `object-src` is left out on purpose: it would block opening student PDFs in a new tab.
 */
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // No page asks for these. Students scan with the phone's own camera app.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // Browsers ignore this on http, so local development is not affected.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async rewrites() {
    return backendProxyUrl ? [{ source: "/backend/:path*", destination: `${backendProxyUrl}/:path*` }] : [];
  },
  partialPrefetching: true,
  // Keep the dev-only Next.js indicator away from the sidebar's bottom-left actions.
  devIndicators: { position: "bottom-right" },
  /**
   * Dev only: hosts other than localhost that may load the dev server's scripts and live updates,
   * e.g. this computer's Wi-Fi address when testing on a phone (DEV_ALLOWED_ORIGINS=10.10.0.26).
   * Next 16 blocks them by default, and a phone then never sees code or style changes.
   */
  allowedDevOrigins: process.env.DEV_ALLOWED_ORIGINS?.split(",").map((host) => host.trim()).filter(Boolean),
  experimental: {
    /**
     * How long the /backend proxy waits for Laravel. Next's default is 30 s, which cut off the
     * student Excel import with a 504 while Laravel was still working.
     */
    proxyTimeout: 5 * 60_000,
    instantInsights: {
      /**
       * Authenticated pages are gated on a session that only the browser knows (Laravel's HttpOnly
       * cookie lives on the backend origin), so AuthGuard keeps them hidden during prerender and
       * automatic validation would flag every page as a "dropped segment". Only routes that
       * explicitly `export const instant = ...` are validated. Public, server-rendered routes added
       * later can opt in per route.
       */
      validationLevel: "manual-warning",
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
