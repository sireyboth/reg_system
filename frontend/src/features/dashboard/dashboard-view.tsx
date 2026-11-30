"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowUp, ChartColumn, ChevronDown, ChevronUp, Icon } from "@/components/icons";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  DataTable,
  IconTile,
  iconTileToneClass,
  PageContainer,
  ProgressBar,
  SearchInput,
  Tabs,
  type DataTableColumn,
} from "@/components/ui";
import type { BadgeTone } from "@/components/ui/badge";
import { cn } from "@/lib/cn";
import {
  applicationTrend,
  applications,
  desk,
  deskTeam,
  feeBars,
  feeRows,
  funnel,
  miniStats,
  payments,
  programs,
  REQUIRED_DOCS,
  studentBars,
  weekBars,
  type ApplicationStatus,
  type DeskChannel,
  type FeeStatus,
} from "./dashboard-data";

type Application = (typeof applications)[number];
type Payment = (typeof payments)[number];

/**
 * Analytics dashboard, composed only from @/components/ui. All figures are SAMPLE DATA (see
 * dashboard-data.ts) until the registration, finance and student modules provide real endpoints.
 */
export function DashboardView() {
  return (
    <PageContainer>
      <h1 className="sr-only">Analytics</h1>
      <div className="flex flex-col gap-5">
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          <TotalStudentsCard />
          <FeesCollectedCard />
          <ApplicationsTrendCard />
        </div>

        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {miniStats.map((s) => (
            <MiniStat key={s.label} {...s} />
          ))}
        </div>

        <TopProgramsCard />

        <div className="grid gap-5 lg:grid-cols-2">
          <ConversionCard />
          <RegistrationDeskCard />
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <FeeReportCard />
          <PaymentHistoryCard />
        </div>

        <RecentApplicationsCard />

        <p className="text-xs text-fg-muted">Sample data for design review. Figures will come from the registration and finance modules.</p>
      </div>
    </PageContainer>
  );
}

/* ---------------------------------------------------------------------------------------------- */

function Change({ up, children, className }: { up: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-[13px] font-medium", className)}>
      <Icon icon={up ? ChevronUp : ChevronDown} size={14} strokeWidth={2.2} />
      <span className="sr-only">{up ? "up" : "down"}</span>
      {children}
    </span>
  );
}

function StatHead({ value, change, label }: { value: string; change?: string; label: string }) {
  return (
    <div>
      <p className="flex items-baseline gap-1.5">
        <span className="text-[17px] font-bold">{value}</span>
        {change && <span className="text-[13px] font-semibold">{change}</span>}
      </p>
      <p className="mt-1 text-sm text-fg-muted">{label}</p>
    </div>
  );
}

/* Row 1: chart stat cards ---------------------------------------------------------------------- */

function TotalStudentsCard() {
  return (
    <Card>
      <div className="flex min-h-[188px] flex-col gap-4">
        <StatHead value="4,812" change="+6.2%" label="Total Students" />
        <div role="img" aria-label="Students per term. Green is new students, purple is returning students." className="mt-auto flex h-[120px] items-end justify-around">
          {studentBars.map((bar) => (
            <div key={bar.label} title={bar.label} className="flex w-2.5 flex-col overflow-hidden rounded-full" style={{ height: `${bar.height}%` }}>
              <div className="bg-chart-green" style={{ flex: bar.newShare }} />
              <div className="bg-chart-purple" style={{ flex: 1 - bar.newShare }} />
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

function FeesCollectedCard() {
  return (
    <Card>
      <div className="flex min-h-[188px] flex-col gap-4">
        <StatHead value="$182.4k" change="-2.3%" label="Fees Collected" />
        <div role="img" aria-label="Fees collected compared with fees invoiced, per month" className="mt-auto flex h-[120px] items-end justify-around">
          {feeBars.map((bar) => (
            <div key={bar.label} title={bar.label} className="flex h-full items-end gap-0.5">
              <div className="w-2.5 rounded-t-[3px] bg-chart-green" style={{ height: `${bar.collected}%` }} />
              <div className="w-2.5 rounded-t-[3px] bg-chart-green-dim" style={{ height: `${bar.invoiced}%` }} />
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

function ApplicationsTrendCard() {
  return (
    <Card className="md:col-span-2 xl:col-span-1">
      <div className="flex min-h-[188px] flex-col gap-3">
        <StatHead value="Applications" label="Last year" />
        <svg role="img" aria-label="Applications over the last 12 months, rising sharply at the end" viewBox="0 0 260 80" preserveAspectRatio="none" className="h-20 w-full flex-1">
          <polyline points={applicationTrend} fill="none" stroke="var(--chart-rose)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <p className="flex justify-between text-[15px] font-bold">
          <span>4,386</span>
          <span className="font-semibold">+24%</span>
        </p>
      </div>
    </Card>
  );
}

/* Row 2: icon stat cards ----------------------------------------------------------------------- */

function MiniStat({ icon, tone, delta, up, value, label, period }: (typeof miniStats)[number]) {
  return (
    <Card>
      <div className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between">
          <IconTile icon={icon} tone={tone} size="sm" />
          <Change up={up} className="flex-row-reverse text-[13.5px] font-semibold">
            {delta}
          </Change>
        </div>
        <div>
          <p className="text-[17px] font-bold">{value}</p>
          <p className="mt-0.5 text-[13.5px] text-fg-muted">{label}</p>
        </div>
        <Badge>{period}</Badge>
      </div>
    </Card>
  );
}

/* Top programs --------------------------------------------------------------------------------- */

function TopProgramsCard() {
  return (
    <Card title="Top Programs by Enrollment">
      <div className="grid items-center gap-8 pb-3 pt-2 lg:grid-cols-[1.1fr_1fr]">
        <figure role="img" aria-label={`Seats filled by program: ${programs.map((p) => `${p.label} ${p.percent}%`).join(", ")}`}>
          <div className="relative flex flex-col gap-3.5 pl-5">
            <div aria-hidden="true" className="absolute -inset-y-2 left-5 right-0 flex justify-between">
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className="border-l border-dashed border-border" />
              ))}
            </div>
            {programs.map((p, i) => (
              <div key={p.label} className="relative flex h-[22px] items-center">
                <span aria-hidden="true" className="absolute -left-5 text-[11.5px] text-fg-muted">
                  {i + 1}
                </span>
                <div
                  className={cn("flex h-5 items-center justify-center truncate rounded-full px-2 text-xs font-medium", p.dark ? "text-[#0a0a0a]" : "text-white")}
                  style={{ width: `${p.percent}%`, background: p.color }}
                >
                  {p.label}
                </div>
              </div>
            ))}
          </div>
          <div aria-hidden="true" className="flex justify-between pl-5 pt-3.5 text-[11.5px] text-fg-muted">
            <span>0%</span>
            <span>25%</span>
            <span>50%</span>
            <span>75%</span>
            <span>100%</span>
          </div>
        </figure>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-7">
          {programs.map((p) => (
            <div key={p.label}>
              <dt className="flex items-center gap-2.5 text-[13px] text-fg-muted">
                <span className="size-[7px] rounded-full" style={{ background: p.color }} aria-hidden="true" />
                {p.label}
              </dt>
              <dd className="ml-[17px] mt-1.5 text-base font-bold">{p.percent}%</dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  );
}

/* Conversion + registration desk --------------------------------------------------------------- */

const wave = "M0,50 C30,50 45,32 70,32 C95,32 110,48 135,48 C165,48 180,10 215,10 C240,10 250,25 260,32";

function ConversionCard() {
  return (
    <Card title="Application conversion" description="Compared to last month">
      <div className="mb-6 mt-1 flex items-center gap-3">
        <span className="text-[28px] font-bold">71.8%</span>
        <Change up>3.2%</Change>
        <svg aria-hidden="true" viewBox="0 0 260 60" preserveAspectRatio="none" className="h-[60px] min-w-20 flex-1">
          <path d={`${wave} L260,60 L0,60 Z`} fill="var(--chart-green)" fillOpacity={0.12} />
          <path d={wave} fill="none" stroke="var(--chart-green)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <ul className="flex flex-col gap-5 pb-1">
        {funnel.map((step) => (
          <li key={step.label} className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[14.5px] font-semibold">{step.label}</p>
              <p className="text-[12.5px] text-fg-muted">{step.note}</p>
            </div>
            <Icon icon={step.up ? ArrowUp : ArrowDown} size={15} />
            <span className="w-14 text-right text-[13px] font-medium">
              <span className="sr-only">{step.up ? "up " : "down "}</span>
              {step.change}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function RegistrationDeskCard() {
  const [channel, setChannel] = useState<DeskChannel>("staff");
  const d = desk[channel];
  return (
    <Card
      title={
        <span className="flex items-center gap-2.5">
          <Icon icon={ChartColumn} size={18} />
          Registration desk
        </span>
      }
    >
      <div className="flex flex-col gap-3.5">
        <Tabs<DeskChannel>
          label="Registration channel"
          value={channel}
          onChange={setChannel}
          className="-mx-5 -mt-1 [&_[role=tab]]:flex-1 [&_[role=tablist]]:w-full"
          items={[
            { value: "staff", label: "Staff" },
            { value: "online", label: "Online" },
            { value: "walk-in", label: "Walk-in" },
          ]}
        />
        <div className="flex items-center gap-3 rounded-xl border border-border px-3.5 py-3">
          <Avatar name={d.name} size="md" />
          <div>
            <p className="text-[13.5px] text-fg-muted">{d.role}</p>
            <p className="text-base font-bold">{d.name}</p>
          </div>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-border px-3.5 py-3">
          <Badge>{d.metric}</Badge>
          <span className="text-lg font-bold">{d.count}</span>
        </div>
        <div className="flex flex-col gap-3 rounded-xl border border-border p-4">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm text-fg-muted">Fees received</p>
              <p className="mt-1 text-lg font-bold">{d.fees}</p>
            </div>
            <span className="inline-flex items-center gap-2 text-lg font-bold">
              <IconTile icon={ArrowUp} size="sm" className="size-6 rounded-full" />
              {d.growth}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex -space-x-2">
              {deskTeam.map((name) => (
                <Avatar key={name} name={name} size="sm" className="border-2 border-surface" />
              ))}
            </div>
            <Button variant="secondary" size="sm" rightIcon={ArrowRight}>
              View all
            </Button>
          </div>
        </div>
        <p className="mt-1 text-center text-[13px] text-fg-muted">
          <strong className="text-sm text-fg">Increase 24%</strong> online registrations this week compared to last week.
        </p>
      </div>
    </Card>
  );
}

/* Fee report + payment history ----------------------------------------------------------------- */

function FeeReportCard() {
  return (
    <Card title="Fee Report" description="Weekly collection overview">
      <div className="flex h-full flex-col">
        <ul className="mt-1 flex flex-col gap-4">
          {feeRows.map((row) => (
            <li key={row.label} className="flex items-center gap-3">
              <IconTile icon={row.icon} tone={row.tone} />
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px] font-semibold">{row.label}</p>
                <p className="text-[12.5px] text-fg-muted">{row.note}</p>
              </div>
              <span className="text-sm text-fg-muted">{row.value}</span>
              <Change up className="w-[60px] justify-end">
                {row.change}
              </Change>
            </li>
          ))}
        </ul>
        <figure role="img" aria-label="Fees collected per weekday this week; Thursday was the highest" className="mt-7 flex min-h-[200px] flex-1 flex-col justify-end">
          <div className="flex h-[150px] items-end justify-around">
            {weekBars.map((bar) => (
              <div key={bar.day} className={cn("w-[30px] rounded-md", bar.day === "TH" ? "bg-chart-orange" : "bg-chart-orange-dim")} style={{ height: `${bar.height}%` }} />
            ))}
          </div>
          <div aria-hidden="true" className="flex justify-around pt-2.5">
            {weekBars.map((bar) => (
              <span key={bar.day} className="w-[30px] text-center text-xs text-fg-muted">
                {bar.day}
              </span>
            ))}
          </div>
        </figure>
      </div>
    </Card>
  );
}

const paymentColumns: DataTableColumn<Payment>[] = [
  {
    key: "method",
    header: "Method",
    cell: (p) => (
      <div className="flex items-center gap-2.5">
        <span className={cn("inline-flex size-9 items-center justify-center rounded-md text-[10px] font-bold tracking-wide", iconTileToneClass(p.tone))}>{p.code}</span>
        <div>
          <p className="font-semibold">{p.ref}</p>
          <p className="text-[12.5px] text-fg-muted">{p.method}</p>
        </div>
      </div>
    ),
  },
  { key: "date", header: "Date", cell: (p) => <span className="text-[12.5px] text-fg-muted">{p.date}</span> },
  {
    key: "amount",
    header: "Amount",
    align: "right",
    cell: (p) => (
      <div>
        <p className="font-semibold">{p.amount}</p>
        <p className="text-xs text-fg-muted">{p.student}</p>
      </div>
    ),
  },
];

function PaymentHistoryCard() {
  return (
    <Card title="Payment History" flush>
      <DataTable caption="Payment history" columns={paymentColumns} rows={payments} getRowId={(p) => `${p.ref}-${p.date}`} />
    </Card>
  );
}

/* Recent applications -------------------------------------------------------------------------- */

const statusTone: Record<ApplicationStatus, BadgeTone> = {
  Approved: "success",
  "In review": "info",
  "Missing docs": "warning",
  Rejected: "danger",
};
const feeTone: Record<FeeStatus, BadgeTone> = { Paid: "success", Unpaid: "warning", Refunded: "danger" };

function RecentApplicationsCard() {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const rows = useMemo(() => {
    const q = query.toLowerCase();
    return q ? applications.filter((a) => a.name.toLowerCase().includes(q) || a.program.toLowerCase().includes(q)) : applications;
  }, [query]);
  const selectedInView = rows.filter((r) => selected.has(r.id)).length;

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const toggleAll = (on: boolean) => setSelected(on ? new Set(rows.map((r) => r.id)) : new Set());

  const columns: DataTableColumn<Application>[] = [
    {
      key: "select",
      header: (
        <Checkbox
          label={<span className="sr-only">Select all applications</span>}
          checked={rows.length > 0 && selectedInView === rows.length}
          indeterminate={selectedInView > 0 && selectedInView < rows.length}
          onCheckedChange={toggleAll}
        />
      ),
      className: "w-10",
      cell: (a) => (
        <Checkbox label={<span className="sr-only">Select {a.name}</span>} checked={selected.has(a.id)} onCheckedChange={(on) => toggle(a.id, on)} />
      ),
    },
    {
      key: "program",
      header: "Program",
      cell: (a) => (
        <div className="flex items-center gap-3">
          <IconTile icon={a.icon} tone={a.tone} />
          <div>
            <p className="font-semibold">{a.program}</p>
            <p className="flex items-center gap-1.5 text-xs text-fg-muted">
              <Avatar name={a.name} size="xs" className="size-[18px] text-[8px]" />
              {a.name}
            </p>
          </div>
        </div>
      ),
    },
    { key: "submitted", header: "Submitted", hideBelow: "md", cell: (a) => <span className="text-fg-muted">{a.submitted}</span> },
    {
      key: "docs",
      header: "Documents",
      hideBelow: "lg",
      cell: (a) => (
        <div className="flex items-center gap-3">
          <span className="w-9 text-fg-muted">{Math.round((a.docs / REQUIRED_DOCS) * 100)}%</span>
          <ProgressBar value={a.docs} max={REQUIRED_DOCS} label={`${a.name} documents`} className="h-[5px] w-36" />
          <span className="font-medium">
            {a.docs}/{REQUIRED_DOCS}
          </span>
        </div>
      ),
    },
    { key: "fee", header: "Fee", cell: (a) => <Badge tone={feeTone[a.fee]}>{a.fee}</Badge> },
    { key: "status", header: "Status", cell: (a) => <Badge tone={statusTone[a.status]}>{a.status}</Badge> },
    // Row actions (RowActions) are added when application detail and review screens exist.
  ];

  return (
    <Card
      title="Recent applications"
      actions={<SearchInput label="Search applications" placeholder="Search applicant" onSearch={setQuery} debounceMs={150} className="w-48 sm:w-56" />}
      flush
      footer={
        <p className="mr-auto text-[13px] text-fg-muted">
          Showing {rows.length} of {applications.length} sample applications
          {selected.size > 0 && ` · ${selected.size} selected`}
        </p>
      }
    >
      <DataTable caption="Recent applications" columns={columns} rows={rows} getRowId={(a) => a.id} />
    </Card>
  );
}
