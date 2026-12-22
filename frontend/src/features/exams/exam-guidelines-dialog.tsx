"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, BookOpen, CalendarDays, CircleCheck, Icon, TriangleExclamationPoint, type IconComponent } from "@/components/icons";
import { usePublicLang } from "@/components/public";
import { Button, Modal } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { StudentExamSchedule as Schedule } from "./api";
import { useExamDates } from "./student-exam-schedule";

/**
 * Rules a student must read after looking up their exam. It can't be closed (no X, Escape or
 * tap outside); the "I agree" button only unlocks once the student has scrolled to the end.
 * Mount it only while it should show, so each lookup starts with the button locked again.
 */
export function ExamGuidelinesDialog({ schedule, onAccept }: { schedule: Schedule; onAccept: () => void }) {
  const { t } = usePublicLang();
  const [readToEnd, setReadToEnd] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  // A marker after the last line: once it is visible the student has scrolled to the end.
  // It also unlocks the button straight away on tall screens where nothing needs scrolling.
  useEffect(() => {
    // The dialog content mounts in a portal a moment later, so wait a frame for the marker.
    let observer: IntersectionObserver | undefined;
    const frame = requestAnimationFrame(() => {
      if (!endRef.current) return;
      observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setReadToEnd(true));
      observer.observe(endRef.current);
    });
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, []);

  return (
    <Modal
      open
      onClose={() => {}}
      dismissible={false}
      hideCloseButton
      accent="wu"
      title={
        <span className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary-soft-fg">
            <Icon icon={BookOpen} size={20} />
          </span>
          <span className="min-w-0">
            <span className="block">{t("Exam guidelines", "មគ្គុទ្ទេសក៍ការប្រឡង")}</span>
            <span className="block text-xs font-medium tracking-wide text-fg-muted uppercase">
              {t("Read to the end to continue", "សូមអានឱ្យចប់ ដើម្បីបន្ត")}
            </span>
          </span>
        </span>
      }
      footer={
        <Button
          size="lg"
          leftIcon={readToEnd ? CircleCheck : ArrowDown}
          disabled={!readToEnd}
          onClick={onAccept}
          className="exam-active h-12 w-full rounded-2xl border-0 text-base hover:opacity-95"
        >
          {readToEnd ? t("I have read and agree", "ខ្ញុំបានអាន និងយល់ព្រម") : t("Scroll down to read all", "សូមរំកិលចុះក្រោម ដើម្បីអានទាំងអស់")}
        </Button>
      }
    >
      <div className="space-y-5">
        <ExamDateCard schedule={schedule} />

        <ol className="space-y-4">
          <Rule
            n={1}
            important
            icon={TriangleExclamationPoint}
            title={t("Most important", "ចំណុចសំខាន់បំផុត")}
            text={t(
              "If you have two or more exams at the same time, choose one subject to sit first. The next subject will be moved to the following time slot.",
              "ប្រសិនបើអ្នកមានវិញ្ញាសាប្រឡងពីរ ឬច្រើនក្នុងពេលតែមួយ សូមជ្រើសរើសប្រឡងមុខវិជ្ជាណាមួយមុនសិន។ មុខវិជ្ជាបន្ទាប់នឹងត្រូវលើកទៅម៉ោងបន្ទាប់។",
            )}
          />
          <Rule
            n={2}
            title={t("Payment receipt", "វិក្កយបត្របង់ប្រាក់")}
            text={t(
              "Bring your payment receipt with you. You need it to be allowed into the exam.",
              "សូមនិស្សិតភ្ជាប់មកជាមួយនូវវិក្កយបត្របង់ប្រាក់ ដើម្បីមានសិទ្ធិចូលរួមការប្រឡង។",
            )}
          />
          <Rule
            n={3}
            title={t("Check your information", "ពិនិត្យព័ត៌មានរបស់អ្នក")}
            text={t(
              "Your exam day, time, room and seat are shown on this page. If anything is wrong, contact the Registrar's Office.",
              "ថ្ងៃ ម៉ោង បន្ទប់ និងលេខតុប្រឡងរបស់អ្នកបង្ហាញនៅលើទំព័រនេះ។ ប្រសិនបើមានព័ត៌មានមិនត្រឹមត្រូវ សូមទាក់ទងការិយាល័យសិក្សា។",
            )}
          />
        </ol>

        <p className="border-t border-border pt-4 text-center text-sm text-fg-muted">
          {t(
            "Please check your personal and exam information carefully before you leave.",
            "សូមពិនិត្យព័ត៌មានផ្ទាល់ខ្លួន និងព័ត៌មានប្រឡងឱ្យបានច្បាស់លាស់ មុនពេលចាកចេញ។",
          )}
        </p>
        <div ref={endRef} aria-hidden="true" className="h-px" />
      </div>
    </Modal>
  );
}

/** The student's own exam day(s): one date, or first – last when the exams span several days. */
function ExamDateCard({ schedule }: { schedule: Schedule }) {
  const { t } = usePublicLang();
  const dates = useExamDates();
  const days = [...new Set(schedule.periods.flatMap((p) => p.exams.map((e) => e.date)))].sort();
  // Nothing scheduled yet (unpaid or pending): no date to show.
  if (days.length === 0) return null;

  return (
    <div className="flex items-center gap-4 rounded-2xl border border-border bg-surface-muted p-4">
      <span className="exam-active grid size-12 shrink-0 place-items-center rounded-xl">
        <Icon icon={CalendarDays} size={22} />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium tracking-wide text-fg-muted uppercase">
          {t("Exam date", "កាលបរិច្ឆេទប្រឡង")}
        </p>
        <p className="text-lg leading-snug font-bold">
          {days.length === 1 ? dates.full(days[0]) : dates.range(days[0], days[days.length - 1])}
        </p>
      </div>
    </div>
  );
}

function Rule({ n, title, text, important, icon }: { n: number; title: string; text: string; important?: boolean; icon?: IconComponent }) {
  return (
    <li
      className={cn(
        "flex gap-3.5",
        // The one rule students miss most often stands out in the warning tone.
        important && "rounded-2xl border border-warning/30 bg-warning-soft p-4",
      )}
    >
      <span
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-full text-sm font-bold",
          important ? "bg-warning text-white" : "bg-primary-soft text-primary-soft-fg",
        )}
      >
        {n}
      </span>
      <div className="min-w-0 pt-1">
        <p className={cn("flex items-center gap-1.5 font-semibold", important && "text-warning-soft-fg")}>
          {icon && <Icon icon={icon} size={16} />}
          {title}
        </p>
        <p className="mt-1 text-sm leading-relaxed text-fg-muted">{text}</p>
      </div>
    </li>
  );
}
