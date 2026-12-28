/**
 * Background of the sign-in screens (staff/student /login, the student /id-photo sign-in), the
 * student's card page on /id-photo and the QR scan page /card/{token}: a soft gradient in the
 * university's ivory, blue and gold, with blurred round glows and large Khmer kbach flowers, all
 * faint (no rings around the flowers: the registrar asked for the plain flower). Pale in light mode,
 * deep navy in dark mode. Fixed behind the page; the styles and the slow motion (which stops for
 * prefers-reduced-motion) are the `.kbach-backdrop` / `.bd-*` classes in globals.css.
 *
 * It sits at z-index -1, so page content shows over it without a z-index of its own; the parent
 * needs `isolate` so it stays above the page's own background.
 */
export function KbachBackdrop() {
  return (
    <div className="kbach-backdrop" aria-hidden="true">
      <div className="bd-orb bd-orb--1" />
      <div className="bd-orb bd-orb--2" />
      <div className="bd-orb bd-orb--3" />
      <div className="bd-kbach bd-kbach--1" />
      <div className="bd-kbach bd-kbach--2" />
      <div className="bd-kbach bd-kbach--3" />
      <div className="bd-grain" />
    </div>
  );
}

/*
 * The frosted-glass sign-in card drawn over the backdrop, shared by /login and the /id-photo sign-in.
 * Frosted white by day, smoky glass at night; put data-accent="wu" on it for the university palette.
 * Text inside should use the theme colours (text-fg, text-fg-muted), not fixed white.
 */
export const GLASS_CARD =
  "rounded-[28px] border border-white/60 bg-white/55 p-6 text-fg shadow-[0_30px_80px_-30px_rgb(20_40_80/0.45)] ring-1 ring-white/40 ring-inset backdrop-blur-2xl backdrop-saturate-150 dark:border-white/20 dark:bg-[rgb(10_16_36/0.4)] dark:shadow-[0_30px_80px_-30px_rgb(0_0_0/0.7)] dark:ring-white/5";

/** Fields on the glass card: see-through, taller for easy tapping, 16 px text so iPhones don't zoom. */
export const GLASS_INPUT =
  "h-12 rounded-xl border-black/10 bg-white/70 text-base text-fg placeholder:text-fg-subtle focus-visible:bg-white/90 dark:border-white/20 dark:bg-white/[0.07] dark:placeholder:text-white/45 dark:focus-visible:border-white/50 dark:focus-visible:bg-white/[0.12]";

/** The gold main button on the glass card. */
export const GLASS_BUTTON = "h-12 rounded-xl border-0 bg-linear-to-b from-[#f0dcaa] to-[#c9a663] text-base font-semibold text-[#0a0f1d] shadow-[0_10px_24px_-10px_rgb(214_185_124/0.8)] hover:brightness-105";

/** The navy blue "sign in" button, the same on every sign-in form. Lighter in dark mode, so it stands out from the card. */
export const LOGIN_BUTTON =
  "h-12 rounded-xl border-0 bg-linear-to-b from-[#24407c] to-[#14264f] text-base font-semibold text-white shadow-[0_10px_24px_-10px_rgb(20_38_79/0.7)] hover:brightness-115 disabled:opacity-60 dark:from-[#3a5ca8] dark:to-[#27437f]";
