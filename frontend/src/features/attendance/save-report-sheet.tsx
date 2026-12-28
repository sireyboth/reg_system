"use client";

import { Download, FileText, RefreshCw, Send } from "@/components/icons";
import { GLASS_BUTTON, usePublicLang } from "@/components/public";
import { Button, LoadingSpinner, Modal, useToast } from "@/components/ui";
import { cn } from "@/lib/cn";
import { canShareFile, downloadToDevice, shareOrDownload } from "@/lib/save-file";

/**
 * Saving the report card, a sheet from the bottom of the phone. The PDF is made first, then the student taps
 * "Share or save": phones open their share sheet only right after a tap, not after waiting for a file.
 */
export function SaveReportSheet({ file, error, onRetry, onClose }: { file: File | null; error: string | null; onRetry: () => void; onClose: () => void }) {
  const { t } = usePublicLang();
  const toast = useToast();
  const big = "h-13 rounded-2xl text-base font-semibold";
  const share = !!file && canShareFile(file);

  return (
    <Modal open size="sm" title={t("Save my report", "រក្សាទុករបាយការណ៍")} onClose={onClose}>
      <div data-accent="wu" className="flex flex-col gap-3 bg-transparent pb-2">
        {error ? (
          <>
            <p role="alert" className="rounded-2xl bg-danger-soft p-4 text-sm text-danger-soft-fg">
              {error}
            </p>
            <Button type="button" size="lg" fullWidth variant="outline" leftIcon={RefreshCw} className={big} onClick={onRetry}>
              {t("Try again", "ព្យាយាមម្តងទៀត")}
            </Button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3 rounded-2xl border border-border p-3.5" aria-live="polite">
              <span className="public-icon size-12 shrink-0 rounded-xl">{file ? <FileText size={22} /> : <LoadingSpinner size={22} label={t("Preparing", "កំពុងរៀបចំ")} />}</span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{file ? file.name : t("Preparing your PDF…", "កំពុងរៀបចំ PDF…")}</p>
                <p className="text-xs text-fg-muted">{file ? `PDF · ${Math.max(1, Math.round(file.size / 1024))} KB` : t("This takes a few seconds.", "សូមរង់ចាំបន្តិច។")}</p>
              </div>
            </div>
            {share && (
              <Button type="button" size="lg" fullWidth leftIcon={Send} className={cn(GLASS_BUTTON, big)} onClick={() => void shareOrDownload(file)}>
                {t("Share or save", "ចែករំលែក ឬរក្សាទុក")}
              </Button>
            )}
            <Button
              type="button"
              size="lg"
              fullWidth
              variant={share ? "outline" : "primary"}
              leftIcon={Download}
              disabled={!file}
              className={cn(!share && GLASS_BUTTON, big)}
              onClick={() => {
                if (!file) return;
                downloadToDevice(file);
                toast.success(t("Report downloaded", "បានទាញយករបាយការណ៍"));
              }}
            >
              {t("Download PDF", "ទាញយក PDF")}
            </Button>
            <p className="text-center text-xs text-fg-muted">{t("Until you close this page, you can share this file again without using another download.", "ដរាបណាមិនទាន់បិទទំព័រនេះ អ្នកអាចចែករំលែកឯកសារនេះម្តងទៀត ដោយមិនអស់ចំនួនដងទាញយកទេ។")}</p>
          </>
        )}
      </div>
    </Modal>
  );
}
