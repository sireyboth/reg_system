import { OfficeContact } from "./office-contact";

/** Footer of every public student page (PublicShell renders it once): the Registrar's Office and its Telegram. */
export function PublicFooter() {
  return (
    <footer className="public-footer public-site-footer relative mt-10 px-4 pt-6 print:hidden">
      <OfficeContact student />
    </footer>
  );
}
