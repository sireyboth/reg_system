/**
 * ROUMDOUL (the studio that built this system) as shown in the public pages' footer
 * (src/components/public/public-footer.tsx). Same values as config/roumdoul.php in the ROUMDOUL
 * shop; each can be overridden with a NEXT_PUBLIC_ROUMDOUL_* variable (see .env.example).
 * An empty value is simply not shown.
 */
const env = (value: string | undefined, fallback: string) => (value ?? fallback).trim();

export const roumdoulConfig = {
  brand: "ROUMDOUL",
  logo: "/roumdoul-logo.png",

  /** Shop website. Empty: the logo links to Telegram and the policy links are hidden. */
  siteUrl: env(process.env.NEXT_PUBLIC_ROUMDOUL_SITE_URL, "").replace(/\/+$/, ""),

  social: {
    facebook: env(process.env.NEXT_PUBLIC_ROUMDOUL_FACEBOOK_URL, "https://www.facebook.com/roumdoulofficial"),
    instagram: env(process.env.NEXT_PUBLIC_ROUMDOUL_INSTAGRAM_URL, "https://www.instagram.com/roumd_oul/"),
    tiktok: env(process.env.NEXT_PUBLIC_ROUMDOUL_TIKTOK_URL, "https://www.tiktok.com/@roumd_oul"),
    telegram: env(process.env.NEXT_PUBLIC_ROUMDOUL_TELEGRAM_URL, "https://t.me/roumdoul_official"),
  },

  /** The «Chat on Telegram» button (the shop's phone chat). */
  telegramChat: env(process.env.NEXT_PUBLIC_ROUMDOUL_TELEGRAM_CHAT_URL, "https://t.me/+85515578707"),
} as const;

export type RoumdoulNetwork = keyof typeof roumdoulConfig.social;
