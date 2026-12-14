import type { NextConfig } from "next";

/**
 * Laravel origin that /backend/* is proxied to (server-side only, read when Next starts/builds).
 * With it set, point NEXT_PUBLIC_API_URL at https://<this-site>/backend/api so the session cookie
 * stays first-party. Unset (local dev): no proxy, the browser talks to NEXT_PUBLIC_API_URL directly.
 */
const backendProxyUrl = process.env.BACKEND_PROXY_URL?.trim().replace(/\/+$/, "");

const nextConfig: NextConfig = {
  cacheComponents: true,
  async rewrites() {
    return backendProxyUrl ? [{ source: "/backend/:path*", destination: `${backendProxyUrl}/:path*` }] : [];
  },
  partialPrefetching: true,
  // Keep the dev-only Next.js indicator away from the sidebar's bottom-left actions.
  devIndicators: { position: "bottom-right" },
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
