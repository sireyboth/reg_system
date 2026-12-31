/**
 * Building blocks for public (no-login) student pages under src/app/(public)/.
 * The (public) layout wraps every page in PublicShell (logo bar, colour backdrop, footer).
 * A new page = PublicPageHeader + PublicCard with StudentIdSearchForm + the module's own result
 * component; PublicStatus for "not found / not yet / invalid link"; PublicBottomBar for the result
 * screen's main actions; SharePublicLink on the staff screen that hands the link out.
 * See README "Public student pages".
 */
export { GLASS_BUTTON, GLASS_CARD, GLASS_INPUT, KbachBackdrop, LOGIN_BUTTON } from "./kbach-backdrop";
export { OfficeContact, OfficeTelegramLink, officeTelegramOf, StudentTelegramLinks, useOfficeTelegram } from "./office-contact";
export { studentPass, useStudentPass } from "./student-pass";
export { PublicBottomBar } from "./public-bottom-bar";
export { PublicFooter } from "./public-footer";
export { getPublicLang, PublicLanguageButton, PublicLanguageToggle, publicLangHeaders, T, usePublicLang, type PublicLang } from "./public-language";
export { PublicCard, PublicShell } from "./public-shell";
export { PublicChip, PublicPageHeader } from "./public-page-header";
export { PublicStatus } from "./public-status";
export { PublicSteps } from "./public-steps";
export { SignedOutCard } from "./signed-out-card";
export { StudentIdSearchForm, firstErrorMessage } from "./student-id-search-form";
export { publicUrl, SharePublicLink } from "./share-public-link";
export { PublicLinkQr } from "./public-link-qr";
