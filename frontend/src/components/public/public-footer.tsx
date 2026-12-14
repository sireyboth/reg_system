"use client";

import { useSyncExternalStore } from "react";
import { roumdoulConfig, type RoumdoulNetwork } from "@/config/roumdoul";
import { usePublicLang } from "./public-language";

/*
 * Footer of every public student page (PublicShell renders it once). A port of the shared
 * invitation footer of the ROUMDOUL shop (resources/views/components/invitation-footer.blade.php),
 * in this app's "midnight & champagne" colours:
 *
 *   back-to-top button on the top edge · gold divider with an ornament
 *   the registration-office help line (in place of the invitation's names / date / love line)
 *   «Created with love by» + the ROUMDOUL block: logo, text, social icons, quick help + Telegram
 *   button, policy links (only when NEXT_PUBLIC_ROUMDOUL_SITE_URL is set), ©.
 *
 * Khmer / English follows the switch in the app bar. Brand values live in src/config/roumdoul.ts.
 */

const ICONS: Record<RoumdoulNetwork, string> = {
  facebook:
    "M22 12.06C22 6.505 17.523 2 12 2S2 6.505 2 12.06c0 5.02 3.657 9.184 8.438 9.94v-7.03H7.898v-2.91h2.54V9.845c0-2.507 1.492-3.89 3.777-3.89 1.094 0 2.238.195 2.238.195v2.46h-1.26c-1.243 0-1.631.772-1.631 1.563v1.877h2.773l-.443 2.91h-2.33V22c4.78-.756 8.438-4.92 8.438-9.94z",
  instagram:
    "M12 2c-2.716 0-3.056.012-4.123.06-1.064.05-1.79.218-2.427.465a4.9 4.9 0 00-1.771 1.153A4.9 4.9 0 002.525 5.45c-.247.637-.416 1.363-.465 2.427C2.012 8.944 2 9.284 2 12s.012 3.056.06 4.123c.05 1.064.218 1.79.465 2.427a4.9 4.9 0 001.153 1.771 4.9 4.9 0 001.771 1.153c.637.247 1.363.416 2.427.465C8.944 21.988 9.284 22 12 22s3.056-.012 4.123-.06c1.064-.05 1.79-.218 2.427-.465a4.9 4.9 0 001.771-1.153 4.9 4.9 0 001.153-1.771c.247-.637.416-1.363.465-2.427.048-1.067.06-1.407.06-4.123s-.012-3.056-.06-4.123c-.05-1.064-.218-1.79-.465-2.427a4.9 4.9 0 00-1.153-1.771A4.9 4.9 0 0018.55 2.525c-.637-.247-1.363-.416-2.427-.465C15.056 2.012 14.716 2 12 2zm0 1.802c2.67 0 2.986.01 4.04.059.976.045 1.505.207 1.858.344.467.182.8.399 1.15.748.35.35.566.683.748 1.15.137.353.3.882.344 1.858.048 1.054.059 1.37.059 4.04s-.01 2.986-.059 4.04c-.045.976-.207 1.505-.344 1.858a3.1 3.1 0 01-.748 1.15 3.1 3.1 0 01-1.15.748c-.353.137-.882.3-1.858.344-1.054.048-1.37.059-4.04.059s-2.987-.01-4.04-.059c-.976-.045-1.505-.207-1.858-.344a3.1 3.1 0 01-1.15-.748 3.1 3.1 0 01-.748-1.15c-.137-.353-.3-.882-.344-1.858-.048-1.054-.059-1.37-.059-4.04s.01-2.986.059-4.04c.045-.976.207-1.505.344-1.858.182-.467.399-.8.748-1.15a3.1 3.1 0 011.15-.748c.353-.137.882-.3 1.858-.344 1.054-.048 1.37-.059 4.04-.059zm0 3.064a5.135 5.135 0 100 10.269 5.135 5.135 0 000-10.27zm0 8.468a3.333 3.333 0 110-6.666 3.333 3.333 0 010 6.666zm6.538-8.671a1.2 1.2 0 11-2.4 0 1.2 1.2 0 012.4 0z",
  tiktok: "M16.5 2h-3.02v13.44a2.7 2.7 0 11-2.7-2.7c.157 0 .31.012.46.036V9.7a5.72 5.72 0 105.72 5.72V9.15a7.06 7.06 0 003.55 1.02V7.16a4.16 4.16 0 01-4.01-4.16V2z",
  telegram:
    "M21.05 2.927a1.5 1.5 0 00-1.523-.245L2.98 9.36a1.31 1.31 0 00.088 2.457l4.377 1.462 1.68 5.393a1 1 0 001.697.372l2.457-2.457 4.522 3.34a1.5 1.5 0 002.37-.94l2.334-14.09a1.5 1.5 0 00-.452-1.61zM9.66 13.996l-.33 3.386-1.36-4.36 9.09-6.99c.19-.146.44.08.28.25l-7.4 7.4a.87.87 0 00-.28.314z",
};
const LABELS: Record<RoumdoulNetwork, string> = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", telegram: "Telegram" };

function BrandIcon({ network, className }: { network: RoumdoulNetwork; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path fillRule="evenodd" clipRule="evenodd" d={ICONS[network]} />
    </svg>
  );
}

const noSubscribe = () => () => {};

/** This year, read in the browser (a prerendered page must not call new Date() while rendering). */
function CurrentYear() {
  return useSyncExternalStore(noSubscribe, () => new Date().getFullYear(), () => null);
}

export function PublicFooter() {
  const { t } = usePublicLang();
  const { brand, logo, siteUrl, social, telegramChat } = roumdoulConfig;
  const networks = (Object.keys(social) as RoumdoulNetwork[]).filter((n) => social[n] && social[n] !== "#");
  const homeUrl = siteUrl || social.telegram;

  function toTop() {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  }

  return (
    <footer className="public-footer public-site-footer relative mt-14 text-center print:hidden">
      <button type="button" onClick={toTop} aria-label={t("Back to top", "ត្រឡប់ទៅដើម")} className="public-totop">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-5">
          <path d="M12 19V5M5 12l7-7 7 7" />
        </svg>
      </button>

      <div className="mx-auto w-full max-w-lg px-4 pt-12">
        {/* gold divider with a small ornament */}
        <div aria-hidden="true" className="mx-auto mb-4 flex max-w-56 items-center gap-3 text-(--wu-gold)">
          <i className="h-px flex-1 bg-linear-to-r from-transparent to-current opacity-60" />
          <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="currentColor">
            <path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z" />
          </svg>
          <i className="h-px flex-1 bg-linear-to-l from-transparent to-current opacity-60" />
        </div>

        <p className="text-base font-semibold">Western University · {t("Registration Office", "ការិយាល័យចុះឈ្មោះ")}</p>
        <p className="mt-1 text-sm text-fg-muted">
          {t("Need help? Visit or call the registration office.", "ត្រូវការជំនួយ? សូមអញ្ជើញមក ឬទូរស័ព្ទទៅការិយាល័យចុះឈ្មោះ។")}
        </p>

        {/* «Created with love by» + the ROUMDOUL block */}
        <p className="mt-8 text-xs font-semibold tracking-[0.24em] text-fg-subtle uppercase">
          Created with love by <span className="text-(--wu-gold)" aria-hidden="true">♥</span>
        </p>

        <div className="public-card mt-4 grid gap-6 p-5 text-left">
          <div className="flex min-w-0 flex-col items-start gap-3">
            <a href={homeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
              <img src={logo} alt="" width={40} height={40} loading="lazy" className="size-10 rounded-full object-contain ring-1 ring-border" />
              <span className="text-lg font-extrabold tracking-wide">{brand}</span>
            </a>
            <p className="text-sm leading-relaxed text-fg-muted">
              {t(
                "Roumdoul — a premium digital services shop, plus many other popular apps, safe and affordable.",
                "រំដួល — ជាហាងផ្ដល់សេវាកម្មឌីជីថលកម្រិតខ្ពស់ ព្រមទាំងកម្មវិធីពេញនិយមជាច្រើនទៀត ប្រកបដោយសុវត្ថិភាព និងតម្លៃសមរម្យ។",
              )}
            </p>
            {networks.length > 0 && (
              <div className="flex flex-wrap gap-2.5">
                {networks.map((n) => (
                  <a key={n} href={social[n]} target="_blank" rel="noopener noreferrer" aria-label={`${brand} on ${LABELS[n]}`} className="public-social">
                    <BrandIcon network={n} className="size-4.5" />
                  </a>
                ))}
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-col items-start gap-3 border-t border-border pt-5">
            <p className="text-base font-bold text-(--wu-gold)">{t("Quick help", "ជំនួយរហ័ស")}</p>
            <p className="flex items-start gap-2 text-sm text-fg-muted">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 size-4 shrink-0">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
              {t("Customer support 24 hours / 7 days", "សេវាកម្មបម្រើអតិថិជន ២៤ ម៉ោង / ៧ ថ្ងៃ")}
            </p>
            <p className="text-sm leading-relaxed text-fg-muted">
              {t("Have a question? Chat with us instantly on Telegram.", "មានចម្ងល់មែនទេ? អាចជជែកជាមួយយើងខ្ញុំភ្លាមៗតាមរយៈ Telegram។")}
            </p>
            {telegramChat && (
              <a href={telegramChat} target="_blank" rel="noopener noreferrer" className="exam-active public-pill-btn">
                <BrandIcon network="telegram" className="size-4.25" />
                {t("Chat on Telegram", "ជជែកតាម Telegram")}
              </a>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-col items-center gap-2.5 border-t border-border pt-4">
          {siteUrl && (
            <nav aria-label={brand} className="flex flex-wrap justify-center gap-x-5 gap-y-1.5 text-sm text-fg-muted">
              <a href={`${siteUrl}/privacy`} target="_blank" rel="noopener noreferrer" className="hover:text-(--wu-gold)">
                {t("Privacy policy", "គោលការណ៍ឯកជនភាព")}
              </a>
              <a href={`${siteUrl}/terms`} target="_blank" rel="noopener noreferrer" className="hover:text-(--wu-gold)">
                {t("Terms of use", "លក្ខខណ្ឌប្រើប្រាស់")}
              </a>
              <a href={`${siteUrl}/feedback`} target="_blank" rel="noopener noreferrer" className="hover:text-(--wu-gold)">
                {t("Send feedback", "ផ្ញើមតិយោបល់")}
              </a>
            </nav>
          )}
          <p className="text-sm text-fg-subtle">
            © <CurrentYear /> {brand}. {t("All rights reserved.", "រក្សាសិទ្ធិគ្រប់យ៉ាង។")}
          </p>
        </div>
      </div>
    </footer>
  );
}
