import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Keep the dev-only Next.js indicator away from the sidebar's bottom-left actions.
  devIndicators: { position: "bottom-right" },
  experimental: {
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
