"use client";

import { useState } from "react";
import { usePublicLang } from "@/components/public";
import { STUDENT_BUTTON, STUDENT_BUTTON_OUTLINE, StudentError, StudentSheet } from "@/components/student";
import { Button, LoadingSpinner } from "@/components/ui";
import { cn } from "@/lib/cn";
import { canShareFile, downloadToDevice, shareOrDownload } from "@/lib/save-file";

/**
 * Saving the report. It asks first, because a report can be saved only a few times a semester. Then the PDF is
 * made, and the student taps once more: phones open their share sheet only right after a tap, not after waiting.
 */
export function SaveReportSheet({ file, error, left, onPrepare, onClose }: { file: File | null; error: string | null; left: number; onPrepare: () => void; onClose: () => void }) {
  const { t } = usePublicLang();
  const [started, setStarted] = useState(false);
  const [saved, setSaved] = useState(false);
  const start = () => {
    setStarted(true);
    onPrepare();
  };
  const text = "mb-4 text-base leading-[1.8] text-fg-muted";

  if (!file && !started) {
    return (
      <StudentSheet title={t("Save the report as PDF?", "រក្សាទុករបាយការណ៍ជា PDF?")} onClose={onClose}>
        <p className={text}>
          {t(`The report can be saved ${left} more ${left === 1 ? "time" : "times"} this semester. This will use 1 time.`, `របាយការណ៍អាចរក្សាទុកបាន ${left} ដងទៀតក្នុងឆមាសនេះ។ ការរក្សាទុកនេះគិតជា 1 ដង។`)}
        </p>
        <Button className={STUDENT_BUTTON} onClick={start}>
          {t("Save PDF", "រក្សាទុក PDF")}
        </Button>
        <Button variant="outline" className={cn(STUDENT_BUTTON_OUTLINE, "mt-2.5")} onClick={onClose}>
          {t("Cancel", "បោះបង់")}
        </Button>
      </StudentSheet>
    );
  }

  if (!file) {
    return (
      <StudentSheet title={error ? t("The PDF was not made", "មិនអាចរៀបចំ PDF បាន") : t("Preparing the PDF…", "កំពុងរៀបចំ PDF…")} onClose={onClose}>
        {error ? (
          <>
            <StudentError>{error}</StudentError>
            <Button className={cn(STUDENT_BUTTON, "mt-4")} onClick={start}>
              {t("Try again", "ព្យាយាមម្តងទៀត")}
            </Button>
          </>
        ) : (
          <div className="flex items-center gap-3 py-4 text-base text-fg-muted">
            <LoadingSpinner size={24} label={t("Preparing", "កំពុងរៀបចំ")} />
            {t("This takes a few seconds.", "សូមរង់ចាំបន្តិច។")}
          </div>
        )}
      </StudentSheet>
    );
  }

  const share = canShareFile(file);
  return (
    <StudentSheet title={saved ? t("Report saved", "បានរក្សាទុករបាយការណ៍") : t("The PDF is ready", "PDF រួចរាល់ហើយ")} onClose={onClose}>
      <p className={text}>
        {t("Until this page is closed, the report can be shared again without using another time.", "មុនពេលបិទទំព័រនេះ អាចចែករំលែករបាយការណ៍ម្តងទៀតបាន ដោយមិនគិតចំនួនដងបន្ថែម។")}
      </p>
      {share && (
        <Button className={STUDENT_BUTTON} onClick={() => void shareOrDownload(file)}>
          {t("Share or save", "ចែករំលែក ឬរក្សាទុក")}
        </Button>
      )}
      <Button
        variant={share ? "outline" : "primary"}
        className={cn(share ? STUDENT_BUTTON_OUTLINE : STUDENT_BUTTON, "mt-2.5")}
        onClick={() => {
          downloadToDevice(file);
          setSaved(true);
        }}
      >
        {t("Download PDF", "ទាញយក PDF")}
      </Button>
    </StudentSheet>
  );
}
