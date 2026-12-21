"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Building, CalendarCheck, CalendarDays, Clock, GraduationCap, IdCard, MapPin, Printer, RefreshCw, Search, Unlink, User } from "@/components/icons";
import { PublicBottomBar, PublicCard, PublicChip, PublicPageHeader, PublicStatus, PublicSteps, StudentIdSearchForm, usePublicLang } from "@/components/public";
import { Button, Skeleton } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { ExamNameSearch } from "./exam-name-search";
import { publicExamApi, type PublicExamPeriod, type StudentExamSchedule as Schedule } from "./api";
import { ExamGuidelinesDialog } from "./exam-guidelines-dialog";
import { ExamDayTips,StudentExamSchedule, StudentPass, useExamDates } from "./student-exam-schedule";

/**
 * Public page (no login): a student types their ID (or name, see ExamNameSearch) and sees their exam day, time, room and seat.
 * Khmer or English, from the switch in the app bar (usePublicLang).
 *  - With `periodCode` (/exam-schedule/{code}, one term's own link): only that exam period.
 *  - Without (/exam-schedule): every recent published period, as a fallback.
 */
export function ExamScheduleLookupView({ periodCode }: { periodCode?: string }) {
  return periodCode ? <PeriodLookup code={periodCode} /> : <GeneralLookup />;
}

function useHeaderText() {
  const { t } = usePublicLang();
  return {
    title: t("Find my exam", "ស្វែងរកការប្រឡងរបស់ខ្ញុំ"),
    description: t(
      "Enter your student ID or name to see your exam day, time, room and seat.",
      "បញ្ចូលអត្តលេខនិស្សិត ឬឈ្មោះ ដើម្បីមើលថ្ងៃ ម៉ោង បន្ទប់ និងលេខតុប្រឡងរបស់អ្នក។",
    ),
  };
}

function GeneralLookup() {
  const text = useHeaderText();
  return <Lookup header={<PublicPageHeader icon={CalendarCheck} title={text.title} description={text.description} />} />;
}

function PeriodLookup({ code }: { code: string }) {
  const { t } = usePublicLang();
  const text = useHeaderText();
  const { data: period, error, loading, refetch } = useRequest((signal) => publicExamApi.period(code, signal), code);

  if (error) {
    return error instanceof ApiError && error.status === 404 ? (
      <>
        <PublicPageHeader icon={CalendarCheck} title={text.title} />
        <PublicStatus
          icon={Unlink}
          tone="danger"
          title={t("This link is not valid", "តំណនេះមិនត្រឹមត្រូវទេ")}
          description={t(
            "Check that you opened the whole link, or ask the Registrar's Office for the right one.",
            "សូមពិនិត្យថាអ្នកបានបើកតំណពេញលេញ ឬសុំតំណត្រឹមត្រូវពីការិយាល័យសិក្សា។",
          )}
        />
      </>
    ) : (
      <>
        <PublicPageHeader icon={CalendarCheck} title={text.title} />
        <PublicStatus
          icon={RefreshCw}
          tone="warning"
          title={t("Could not load this page", "មិនអាចបើកទំព័រនេះបានទេ")}
          description={getErrorMessage(error)}
          action={
            <Button variant="outline" leftIcon={RefreshCw} onClick={refetch}>
              {t("Try again", "ព្យាយាមម្តងទៀត")}
            </Button>
          }
        />
      </>
    );
  }

  if (loading || !period) return <LoadingHeader />;

  const header = <PeriodHeader period={period} />;
  if (!period.published) {
    return (
      <>
        {header}
        <PublicStatus
          icon={Clock}
          title={t("Schedule coming soon", "កាលវិភាគនឹងចេញឆាប់ៗនេះ")}
          description={t(
            "Your room and seat will appear here once the Registrar's Office publishes the schedule. Please check back later.",
            "បន្ទប់ និងលេខតុរបស់អ្នកនឹងបង្ហាញនៅទីនេះ នៅពេលការិយាល័យសិក្សាជូនដំណឹងកាលវិភាគ។ សូមពិនិត្យម្តងទៀតនៅពេលក្រោយ។",
          )}
        />
      </>
    );
  }
  return <Lookup header={header} periodCode={code} />;
}

/** Hero naming the exam of a per-term link, so students know they are on the right page. */
function PeriodHeader({ period }: { period: PublicExamPeriod }) {
  const text = useHeaderText();
  const dates = useExamDates();
  return (
    <PublicPageHeader
      icon={CalendarCheck}
      eyebrow={period.title}
      title={text.title}
      description={text.description}
      chips={
        <>
          {period.term_title && <PublicChip icon={GraduationCap}>{period.term_title}</PublicChip>}
          <PublicChip icon={CalendarDays}>{dates.range(period.start_date, period.end_date)}</PublicChip>
          {period.campus && <PublicChip icon={Building}>{period.campus}</PublicChip>}
        </>
      }
    />
  );
}

function LoadingHeader() {
  return (
    <div aria-busy="true" aria-label="Loading" className="flex flex-col items-center gap-3">
      <Skeleton className="size-14 rounded-2xl" />
      <Skeleton className="h-5 w-40 rounded-full" />
      <Skeleton className="h-9 w-56" />
      <Skeleton className="mt-6 h-48 w-full rounded-[20px]" />
    </div>
  );
}

/** ID or name search, then the student's pass and tickets. */
function Lookup({ header, periodCode }: { header: React.ReactNode; periodCode?: string }) {
  const { t } = usePublicLang();
  const params = useSearchParams();
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  // Only the first visit auto-searches a ?id= link; "Search another ID" must show an empty form.
  const [searchedOnce, setSearchedOnce] = useState(false);
  // Every found schedule opens the exam guidelines; the student must accept them to continue.
  const [guidelinesAccepted, setGuidelinesAccepted] = useState(false);
  // Search by student ID (default) or, for a student who forgot it, by name.
  const [mode, setMode] = useState<SearchMode>("id");

  const show = (found: Schedule) => {
    setSearchedOnce(true);
    setGuidelinesAccepted(false);
    setSchedule(found);
  };

  if (!schedule) {
    // Phone: one column (hero, then the form). Computer: hero + steps on the left, form on the right.
    return (
      <div className="public-wide lg:grid lg:min-h-[calc(100dvh-16rem)] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-center lg:gap-16">
        <div>
          {header}
          <LookupSteps />
        </div>
        <PublicCard className="exam-rise space-y-5 lg:p-8">
          <SearchModeSwitch mode={mode} onChange={setMode} />
          {mode === "id" ? (
            <StudentIdSearchForm
              defaultValue={searchedOnce ? "" : (params.get("id") ?? "")}
              autoSubmit={!searchedOnce}
              submitLabel={t("Show my exam", "បង្ហាញការប្រឡងរបស់និស្សិត")}
              onSearch={async (code) => show(await publicExamApi.lookup(code, periodCode))}
              hint={t("Your student ID is printed on your student ID card.", "អត្តលេខនិស្សិតមាននៅលើកាតសម្គាល់ខ្លួននិស្សិតរបស់អ្នក។")}
            />
          ) : (
            <ExamNameSearch periodCode={periodCode} onPick={async (match) => show(await publicExamApi.lookupByKey(match.key, periodCode))} />
          )}
        </PublicCard>
      </div>
    );
  }

  const searchAgain = () => {
    setSchedule(null);
    window.scrollTo({ top: 0 });
  };
  const actions = (
    <>
      <Button variant="outline" size="lg" leftIcon={Search} onClick={searchAgain} className="h-12 flex-1 rounded-2xl text-base">
        {t("Search again", "ស្វែងរកម្តងទៀត")}
      </Button>
      <Button
        size="lg"
        leftIcon={Printer}
        onClick={() => window.print()}
        className="exam-active h-12 flex-1 rounded-2xl border-0 text-base hover:opacity-95"
      >
        {t("Save / print", "រក្សាទុក / បោះពុម្ព")}
      </Button>
    </>
  );

  // Phone: pass, schedule, tips in one column, actions in the bottom bar.
  // Computer: the pass and the actions stay in a sticky side column; schedule and tips fill the rest.
  return (
    <div className="public-wide flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] lg:items-start lg:gap-10">
      <aside className="lg:sticky lg:top-20 lg:space-y-4">
        <StudentPass schedule={schedule} />
        <div className="hidden gap-3 lg:flex print:hidden">{actions}</div>
      </aside>
      <div className="min-w-0 space-y-8">
        {/* A per-term link already names its period in the page; the general page names each one. */}
        <StudentExamSchedule schedule={schedule} showPeriodHeading={!periodCode || schedule.periods.length > 1} />
        <ExamDayTips />
      </div>

      {/* Main actions under the thumb, like a phone app. */}
      <PublicBottomBar phoneOnly>{actions}</PublicBottomBar>

      {!guidelinesAccepted && <ExamGuidelinesDialog schedule={schedule} onAccept={() => setGuidelinesAccepted(true)} />}
    </div>
  );
}

type SearchMode = "id" | "name";

/** Two-option switch above the search form: by student ID or by name. */
function SearchModeSwitch({ mode, onChange }: { mode: SearchMode; onChange: (mode: SearchMode) => void }) {
  const { t } = usePublicLang();
  const options = [
    { id: "id" as const, icon: IdCard, label: t("Student ID", "អត្តលេខ") },
    { id: "name" as const, icon: User, label: t("Name", "ឈ្មោះ") },
  ];
  return (
    <div role="tablist" aria-label={t("Search by", "ស្វែងរកតាម")} className="grid grid-cols-2 gap-1 rounded-2xl bg-surface-muted p-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          aria-selected={mode === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "flex h-10 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors",
            mode === o.id ? "exam-active shadow-sm" : "text-fg-muted hover:text-fg",
          )}
        >
          <o.icon className="size-4" aria-hidden="true" />
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** "How it works" under the hero (computer only, see PublicSteps). */
function LookupSteps() {
  const { t } = usePublicLang();
  const steps = [
    { icon: IdCard, text: t("Type your student ID or name", "វាយអត្តលេខនិស្សិត ឬឈ្មោះរបស់អ្នក") },
    { icon: MapPin, text: t("See your day, time, room and seat", "មើលថ្ងៃ ម៉ោង បន្ទប់ និងលេខតុ") },
    { icon: Printer, text: t("Save or print your timetable", "រក្សាទុក ឬបោះពុម្ពកាលវិភាគ") },
  ];
  return <PublicSteps steps={steps} />;
}
