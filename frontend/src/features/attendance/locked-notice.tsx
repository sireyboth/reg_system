import { OfficeTelegramLink } from "@/components/public";
import { Callout } from "@/features/exams/ui";

/** For a lecturer who forgot to show the QR code: only the office can open that day for marking by hand. */
export function LockedNotice() {
  return (
    <Callout tone="warning" title="Forgot to open the class for scanning?" className="mb-5">
      <p>Send the class, the date and your reason to the Registrar&apos;s Office. They will let you mark that day by hand.</p>
      <div className="mt-2.5">
        <OfficeTelegramLink />
      </div>
    </Callout>
  );
}
