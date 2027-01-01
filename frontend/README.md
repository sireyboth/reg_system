# Reg System — Frontend

The application shell and design system for Reg System. It is built so business modules
(registrations, students, reports, …) can be added without restructuring anything.

**Stack:** Next.js 16 (App Router, Cache Components) · React 19.3 · TypeScript · Tailwind CSS v4 ·
`lucide-react` (icons) · shadcn/ui (`components.json`, Radix via `radix-ui`) · Sonner (toasts).
There is no state or animation library.

**Visual style:** modern and calm. Light by default (dark available), white cards on a cool
off-white canvas, one indigo accent (`--primary`) for actions, selection and the current page,
hairline borders, 10–14px corners and a very soft shadow. No gradient washes or glows on admin
pages; other colours carry meaning (status, charts, categories). The public student pages keep
their own navy and gold palette (see below). Hierarchy comes from typography and spacing.

**On phones:** `DataTable` rows turn into cards (mark the column that names a row with
`cardTitle`), filters fold behind one button (`FilterPanel`), and a card's header buttons drop
under its title. Check every new screen at about 390px wide.

### Adding shadcn/ui components

```bash
npx shadcn@latest add popover   # → src/components/shadcn/
```

Two layers:

- **`src/components/shadcn/`**: shadcn/ui source (Radix primitives + `cva`), owned by us and
  restyled with our tokens. Use these directly when you need full composition (e.g. a custom
  `DropdownMenu` with checkbox items).
- **`src/components/ui/`** (`@/components/ui`): the app's components, built on the shadcn layer, with
  the app's simpler API (`<Button loading leftIcon>`, `<Modal open onClose title footer>`, …).
  Feature code should normally import from here.

shadcn color names (`bg-background`, `text-muted-foreground`, `bg-popover`, `border-input`, …) are
mapped onto our tokens in `globals.css`, so added components follow both themes. After adding one:
replace `lucide-react` imports with `@/components/icons`; replace Tailwind palette colors
(`gray-400`, `neutral-*`, `text-black`/`dark:text-white`, `bg-black/50` → `bg-overlay`) with tokens,
because the default palette is removed; in inline styles use `var(--surface)` / `var(--border)`
rather than `var(--color-…)` (those variables are inlined by Tailwind and do not exist at runtime).
One `TooltipProvider` in AppProviders serves every tooltip.

---

## Quick start

```bash
cd frontend
npm install
cp .env.example .env.local      # then edit; see "Environment" below
npm run dev                     # http://localhost:3000
```

| Command         | What it does                                            |
| --------------- | ------------------------------------------------------- |
| `npm run dev`   | Development server with hot reload                      |
| `npm run build` | Production build (type-checks and prerenders all routes) |
| `npm run start` | Serve the production build                              |
| `npm run lint`  | ESLint (Next.js + React Hooks rules)                    |

Run the backend separately: `cd backend && php artisan serve` (http://localhost:8000).

## Environment

All variables are `NEXT_PUBLIC_*`. They are embedded in the browser bundle at build time, so
**never put secrets in them**. See `.env.example`.

| Variable                  | Default                                 | Purpose                                             |
| ------------------------- | --------------------------------------- | --------------------------------------------------- |
| `NEXT_PUBLIC_API_URL`     | `http://localhost:8000/api`             | Laravel API base                                    |
| `NEXT_PUBLIC_BACKEND_URL` | API URL without `/api`                  | Laravel origin for `/sanctum/csrf-cookie`, `/login`, `/logout` |
| `NEXT_PUBLIC_AUTH_MODE`   | `sanctum`                               | `mock` = dev-only fake session (see Authentication) |

---

## Folder structure

```
src/
├─ app/                        Routes only. Pages are thin and render a feature view.
│  ├─ layout.tsx               Root: font, theme boot script, global providers
│  ├─ globals.css              Design tokens, both themes, motion, shell/sidebar CSS
│  ├─ not-found.tsx
│  ├─ (auth)/                  Sign-in pages (GuestGuard): /login (office), /lecturer
│  ├─ (public)/                Student pages, no login: /docs, /exam-schedule (see below)
│  └─ (app)/                   Authenticated routes (AuthGuard + AppShell)
│     ├─ layout.tsx  loading.tsx  error.tsx
│     ├─ page.tsx              /            Dashboard
│     ├─ settings/             /settings
│     └─ ui/{actions,forms,data}/  UI Library reference pages
├─ features/                   One folder per module: views, module components, module API calls
│  ├─ auth/  dashboard/  settings/  ui-library/
├─ components/
│  ├─ icons.tsx                The ONLY place lucide-react is imported. Icon wrapper + motion
│  ├─ shadcn/                  shadcn/ui source (Radix + cva), restyled with our tokens
│  ├─ ui/                      App component library built on shadcn/ (import from "@/components/ui")
│  ├─ public/                  Building blocks for public student pages (import from "@/components/public")
│  └─ layout/                  App shell: sidebar, top bar, guards, shell context
├─ config/
│  ├─ app.ts                   Runtime config + auth mode/endpoints
│  └─ navigation.ts            Sidebar + breadcrumb source of truth
├─ hooks/                      useRequest, useAsyncAction, useDebouncedValue, useMediaQuery, …
├─ lib/
│  ├─ api/                     HTTP client, ApiError
│  ├─ auth/                    Auth service (Sanctum / mock), redirect safety, types
│  ├─ preferences.ts           Theme + sidebar persistence and pre-paint boot script
│  └─ persisted-store.ts  cn.ts
└─ providers/                  ThemeProvider, AuthProvider, AppProviders
```

**Rules of thumb:** `app/` holds routing only. Feature code lives in `features/<module>`. If a piece
of UI is needed by two modules, it belongs in `components/ui`.

---

## Public student pages (no login)

Pages students open from a shared link, without an account. They live in two groups, without a guard or
the app shell:

- `src/app/(student)/`: the new design for students and parents (`/home`, `/my-calendar`,
  `/attendance-report`, `/id-photo`). Built with `@/components/student`; colours are the "office" palette in
  `globals.css` (5d), typeface Google Sans for English and Khmer. Parents read the report too: write full, plain sentences
  about "the student", never a code or number alone (`features/attendance/student-report-text.ts`).
  They look like a school app: pastel cards and black, **without blue** (registrar, 2026-12-31), with the
  floating bottom bar `StudentNav` in the layout (`<StudentBody nav>` keeps it, other screens slide it away).
  Wrap each `page.tsx` in `StudentPage`, which slides the page in when a student switches. The pictures of `/home` are
  drawn in `features/student-home/home-art.tsx`.
  Signing in and changing the password use the whole-screen `SignInFrame` in `features/student-sign-in/`:
  crest, glass card, navy and gold, the same on every student page (registrar, 2026-12-31).
- `src/app/(public)/`: the earlier design (`/docs`, `/exam-schedule`, `/attend`, `/card`),
  built with `@/components/public`.

`/home` leaves out Exam schedule and Digital Docs on purpose (registrar, 2026-12-29). Their links still
work; to show one again, add a `ServiceCard` in `features/student-home/student-home-view.tsx`.

The backend routes are outside the `auth:sanctum`
group in `backend/routes/api.php`, under `/api/public/...`, and **always rate limited** (`throttle`).

| Page             | What the student does                                     | Backend                                    | Staff share button          |
| ---------------- | --------------------------------------------------------- | ------------------------------------------ | --------------------------- |
| `/home`          | Opens after the ID card sign-in (ID + shared password), once per phone (`student-pass.ts`), until Sign out; the ID card page then opens without asking again; this does not count toward the 3 ID card sign-ins. Start page for students and parents: attendance report, ID card photo, office Telegram, and the student's next dates once they have opened their calendar on this phone. Also the office's notices, absence rules (`config/attendance.php`), common questions (`home-info.tsx`), and opening hours and place (hidden until filled in) | `PublicAcademicCalendarController` (`mine`), `PublicStudentHomeController`, `PublicPhotoController` (`check`) | (none). Staff write the notices, hours and place on `/student-home` |
| `/id-photo`      | The student's Profile. Opens with the sign-in of `/home`, or signs in (student ID + portal password); remembered on the phone until Sign out. Shows study details, checks their card, uploads a photo, downloads the card | `PublicPhotoController`                    | ID Cards screen             |
| `/card/{token}` | Opened by scanning an ID card's QR code: university logo, the student's current photo, a green "VALID" seal and the student's details, or red "Not valid" for a dropped-out / deferred student (`CardValidity`) | `PublicCardController` | Printed on every card (QR) |
| `/exam-schedule/{code}` | One exam period only (each term has its own link): day, time, room, seat | `PublicExamScheduleController` → `StudentExamSchedule` service | "Copy student link" on the exam period screen |
| `/exam-schedule`  | Fallback: every recent published period for their ID       | same                                       | (none, share only if needed) |
| `/my-calendar`    | Signs in with student ID + password (changes it here too); the phone then stays signed in for 180 days or until the password changes (`CalendarKey`). The dates follow the student's batch, their own current year and semester, and weekday / weekend. Sees only: class and make-up start and end, result announcement, supplementary exam 1 and 2 admission and results, and the next semester's start (no name) | `PublicAcademicCalendarController` | "Copy student link" on the Academic Calendar page |
| `/docs`           | Digital Docs: signs in (student ID + the student's password: `123` until changed, locked after 3 wrong tries), sends a Drop Out / Long Leave request (phone, date, Long Leave also a return date at least 2 days later, reason, attachment, tick box), gets a receipt with QR, sees their request history | `StudentPortalController` (token sign-in, `student.portal` middleware) | Digital Docs screens (Drop Out / Long Leave) |
| `/docs/check/{token}` | Opened by a request's QR code: reference, student, status and who approved. No reason, phone or attachment | `PublicRequestCheckController` | Shown on every request receipt |
| `/attend/{code}?t=…` | Opened by scanning the lecturer's rotating QR (changes every 30 s). The first time, the student types only their student ID (no password); that phone is then the only one for the ID, and works for no other ID. Shows a large P or L for the session running now and both sessions of the day (session 2 starts only when the lecturer taps it), and may be scanned as often as wished: it counts once. Warns at 6 / 10 / 13 / 16 absences. No location is asked. A new phone or browser, or a phone linked to another ID, is refused until the lecturer or the office taps "Enable scan" next to the student (another ID's phone: that session only, the phone stays with its owner), or the office removes the link | `PublicAttendanceController` → `AttendanceScanner` service, `throttle:attendance` | Session screen in Attendance (QR on screen, never printed) |
| `/attendance-report` | The student's own report card: scores and attendance of every subject this semester, on screen any time, as PDF 3 times a semester (phone share sheet), and what each number of absences leads to. Opens only on a phone that has checked in to a class, because the portal password is shared | `PublicAttendanceController` (`report`, `report/download`) → `ReportCard` service | Button at the bottom of the scan result |

Each exam period has a random `public_code` (made automatically), so its link is
`/exam-schedule/{public_code}` and cannot be guessed by counting ids. Students only see a period once
it is **locked or closed** (a draft schedule can still move); before that, the term link says "not
published yet". The general `/exam-schedule` shows every published period that ended no more than
30 days ago (`StudentExamSchedule::VISIBLE_DAYS_AFTER_END`). Subjects without a seat are listed as
"Not paid yet" or "Seat not given yet". Add `?id=0015764` to either link to open straight on that
student's timetable (it searches automatically).

The search box takes a student ID **or a name**: text with a digit is looked up as an ID, text without
digits as a name (IDs always have digits, names never do). For a name, the page shows `NameMatches`
(`features/exams/exam-name-search.tsx`). The server lists at
most 8 matching students (name, major, batch, and the ID masked as `••••909`), or none and "type your
full name" when more match, so the page cannot list every student. Tapping a row opens the timetable
through a 30-minute encrypted key, and the pass keeps the ID masked: the full ID is never shown after
a name search, because it is the sign-in name of `/id-photo`, `/docs` and `/attend`. Name search is
rate limited on its own (`throttle:exam-name-search`: 15 a minute, 120 an hour per IP).

### Adding a new public page

Reuse the pieces in `@/components/public`; a new page is only composition. The `(public)` layout
already wraps every page in `PublicShell` (app bar, "midnight & champagne" palette: midnight navy, champagne gold accent, ivory / ink-navy canvas,
footer with the Registrar's Office and its Telegram, `OfficeContact`), so a page
only renders its content:

```tsx
<PublicPageHeader icon={SomeIcon} eyebrow="Term name" title="Find my …"
  description="One line on what this page does." chips={<PublicChip icon={CalendarDays}>…</PublicChip>} />
<PublicCard>
  <StudentIdSearchForm onSearch={async (code) => setResult(await myApi.lookup(code))} />
</PublicCard>                                       // big ID field + gradient button, errors handled
{result && <MyResultComponent data={result} />}      // display-only, lives in the feature
<PublicBottomBar><Button …>Search again</Button><Button …>Print</Button></PublicBottomBar>
                                                     // result screen's actions, fixed under the thumb
<PublicStatus icon={Clock} title="Coming soon" description="…" />   // not yet / not found / bad link
```

On the staff screen: `<SharePublicLink path="/my-page" copyLabel="Copy student link" />`.

**Khmer / English.** Every public page is in both languages; the student switches with **ខ្មែរ | EN**
in the app bar (Khmer by default, remembered on the phone). Write each text in both, where it is used:

```tsx
const { t, km } = usePublicLang();
<p>{t("Room", "បន្ទប់")}</p>                          // in server components: <T en="…" km="…" />
api.post(url, body, { skipAuthRedirect: true, headers: publicLangHeaders() })   // server replies in that language
```

On the backend, public controllers `use SpeaksStudentLanguage` and write messages as
`$this->say($request, 'English…', 'ខ្មែរ…')`. Dates: do not rely on `Intl` for Khmer (many phones lack
it); use the written-out names in `useExamDates()` (`features/exams/student-exam-schedule.tsx`).

Look and feel (keep new pages to this bar): built like a phone app — sticky frosted app bar
(PublicShell), phone-width column even on a computer, a coloured header card for "who", content as
cards and grouped lists, main actions in `PublicBottomBar`. Text: labels 14px sentence case (no
tiny uppercase), body 16px, key facts 18–20px bold. Colours stay formal: midnight + one gold accent, no rainbow or glows. Solid `public-card`s, midnight
`public-icon` / `exam-active` for the main action, big numbers for what students look for (room,
seat), `exam-rise` entrance animation, and a designed state for every outcome (loading, not found,
not published, invalid link). Reusable CSS lives in `globals.css` section "5c. PUBLIC STUDENT PAGES".
Check every page on a phone width in both light and dark before shipping.

Rules: the API call passes `{ skipAuthRedirect: true }`; the backend returns only what the student
needs to see (no phone numbers, no internal notes) and gives a validation error on `student_code`
when nothing is found; keep the result component display-only so staff screens can reuse it
(e.g. `StudentExamSchedule` in `features/exams/student-exam-schedule.tsx`).

---

## Design system

### Tokens and themes (`src/app/globals.css`)

- Colors are CSS variables on `:root` / `[data-theme="light"]` and `[data-theme="dark"]`:
  `--bg`, `--surface`, `--surface-raised`, `--surface-muted`, `--border`, `--fg`, `--fg-muted`,
  `--primary`, `--success`, `--warning`, `--danger`, `--info` (+ `-soft`, `-soft-fg`, `-hover`
  variants), elevation, motion and layout tokens.
- Tailwind's default color palette is **removed** (`--color-*: initial`). Only token-based utilities
  exist: `bg-surface`, `text-fg-muted`, `border-border`, `bg-primary-soft`, … You cannot write
  `bg-blue-500` by accident.
- Both themes are complete. Dark mode uses dark greys (not black), lighter raised surfaces for
  depth, and desaturated accents so long sessions stay comfortable.

### How the theme system works

1. An inline script in `<head>` (`preferencesBootScript`) reads `localStorage` and sets
   `data-theme` (and `data-sidebar`) on `<html>` **before first paint**. There is no flash.
2. `ThemeProvider` reads the same store through `useSyncExternalStore`. It keeps `<html>` in sync
   when the user changes the theme, when the OS setting changes (on "System"), and across tabs.
3. `useTheme()` returns `{ preference, resolvedTheme, setPreference, toggle }`. The preference is
   `light | dark | system`. The top-bar toggle switches light/dark; Settings offers all three.

### Typography

**Poppins** for English and **Google Sans** for Khmer, on every screen (student pages: Google Sans for both). Poppins has no Khmer letters, so
the browser takes those from the next font in the list; no class is needed. `next/font/google` downloads
both at build time and serves them from this app, with no runtime request to Google. They are mapped to
Tailwind's `font-sans`, `font-serif` **and** `font-mono`, and form controls inherit them.

Printed papers keep the fonts their A4 layout was fitted to: **Kantumruy Pro** (`.print-page` in
`globals.css`, and the Khmer lines of the ID card), **Moul** for formal Khmer titles, and the fonts of the
official letters. Moul is also the face of the university's Khmer name beside the logo on screen.

### Icons

- Use `lucide-react` **only through** `@/components/icons`, and render with the wrapper:
  `<Icon icon={Settings} size={18} motion="rotate" />`.
- To use a new icon, add it to the export list in `components/icons.tsx`.
- `motion` (`nudge`, `nudge-left`, `nudge-down`, `pop`, `rotate`, `spin`, `wiggle`) plays once when
  the nearest `.motion-host` ancestor (buttons, nav items, menu items) is hovered or focused.
  Only loading spinners animate continuously.
- No emoji anywhere in the UI.

### Motion

One easing family (`--ease-out`, `--ease-in`, `--ease-standard`) and three durations
(`--duration-fast` 120ms, `--duration-base` 180ms, `--duration-slow` 260ms) are used everywhere:
dropdowns, dialogs, drawers, toasts, sidebar, tabs and buttons. `prefers-reduced-motion` removes
movement globally; spinners and progress bars keep running, slowed, so loading stays visible.

---

## Application shell and navigation

### Adding a menu item or module

Navigation is data. Edit **`src/config/navigation.ts`**:

```ts
{
  id: "registrations",
  label: "Registrations",
  items: [
    { type: "link", id: "reg-list", label: "All registrations", href: "/registrations", icon: ClipboardList },
    {
      type: "group", id: "reports", label: "Reports", icon: ChartBar,
      children: [
        { type: "link", id: "reports-daily", label: "Daily", href: "/reports/daily" },
      ],
    },
  ],
}
```

The sidebar, active states, group auto-expansion, rail tooltips and breadcrumbs all update from this.
`permission: "registrations.view"` hides an item unless `user.permissions` contains it. That only
keeps the UI tidy; **the backend must still authorize the request.**

### Sidebar behavior

| Width        | Behavior                                                                   |
| ------------ | -------------------------------------------------------------------------- |
| < 768px      | Off-canvas drawer opened from the top bar; closes on navigation, Escape, or scrim click; `inert` while closed |
| 768–1279px   | Icon rail with tooltips; the toggle expands it as an overlay               |
| ≥ 1280px     | Docked; expanded or collapsed. The choice persists in `localStorage` and is applied before paint |

The layout is driven by CSS from `html[data-sidebar]` and `[data-open]`, so the correct width renders
on first paint without JavaScript. `useShell()` exposes `collapsed`, `toggleSidebar`, `mobileOpen`,
`isRail` and `requestLogout`.

### On phones (below 768px)

- `components/layout/tab-bar.tsx`: the bottom bar. It shows up to four pages the user may open (`getTabLinks` in `config/navigation.ts`) and Menu. A page with its own bottom buttons calls `useTabBarHidden()`.
- The top bar shows the page name and a back arrow on inner pages, so `PageHeader` and `ExamHero` hide the same title. Pass `titleInTabs` when tabs already name the page.
- Put filters in `FilterPanel`, give tab rows the `tab-strip` class, and use `dt-stack` with `data-label` so table rows become cards (below 640px).
- The styles are in `globals.css`, section 5a.

### Routing and page transitions

- `(app)/layout.tsx` renders `AuthGuard` and `AppShell` once. The shell is never remounted when you
  navigate; only the page changes.
- With Cache Components, Next.js keeps recently visited pages mounted but hidden (React
  `<Activity>`), so form drafts, filters and scroll position survive back/forward navigation.
  Hidden pages' effects are cleaned up, which releases Radix overlays' focus traps and scroll locks.
- **Every page wraps its content in `<PageContainer>`.** It applies consistent width and padding and
  React's `<ViewTransition>`, which crossfades and lifts page content on navigation. The sidebar and
  top bar are anchored with `view-transition-name`, so the frame never moves. Browsers without the
  View Transitions API simply skip the animation.

### Adding a page

```
src/features/students/students-view.tsx      "use client" view, composes components/ui
src/app/(app)/students/page.tsx               export metadata, render <StudentsView />
src/config/navigation.ts                      add the nav entry
```

```tsx
// src/app/(app)/students/page.tsx
import type { Metadata } from "next";
import { StudentsView } from "@/features/students/students-view";
export const metadata: Metadata = { title: "Students" };
export default function Page() { return <StudentsView />; }

// src/features/students/students-view.tsx
"use client";
export function StudentsView() {
  return (
    <PageContainer>
      <PageHeader title="Students" description="…" actions={<Button leftIcon={Plus}>Add student</Button>} />
      {/* Card, DataTable, … */}
    </PageContainer>
  );
}
```

Pages under `(app)` are protected automatically. Add `loading.tsx` / `error.tsx` inside a module
folder only if it needs something different from the shared ones.

---

## Component library (`@/components/ui`)

| Group      | Components |
| ---------- | ---------- |
| Actions    | `Button` (variants, sizes, `loading`, icons), `ButtonLink`, `IconButton` (required `label`, optional tooltip), `Dropdown` |
| Forms      | `Input`, `PasswordInput`, `SearchInput` (debounced), `Select` (`onValueChange`), `Checkbox` (`onCheckedChange`), `RadioGroup`, `Switch`, `Field` |
| Overlays   | `Modal`, `Drawer`, `ConfirmationDialog` (async-aware), `Tooltip`, `ToastProvider` / `useToast()` (Sonner) |
| Navigation | `Tabs`, `Breadcrumb`, `Pagination` |
| Display    | `Card`, `Badge`, `Avatar`, `DataTable` |
| States     | `LoadingSpinner`, `PageLoader`, `ProgressBar`, `Skeleton`, `SkeletonText`, `PageSkeleton`, `EmptyState`, `ErrorState` |
| Layout     | `PageHeader`, `PageContainer` |

The **UI Library** pages (`/ui/actions`, `/ui/forms`, `/ui/data`) are the living reference: every
component in every state, in both themes.

How the pieces connect:

- Every component is built on its shadcn/ui counterpart in `components/shadcn` (Button, Input,
  Label, Select, Checkbox, RadioGroup, Switch, Dialog, Sheet, AlertDialog, DropdownMenu, Tooltip,
  Tabs, Badge, Avatar, Card, Breadcrumb, Pagination, Table, Skeleton, Sonner).
- All text-like controls share `Field` (shadcn `Label`, hint, error, `aria-describedby`) and the
  shadcn `Input` look (`inputClasses`), so errors, focus rings and disabled styles match everywhere.
- `Modal` (Dialog), `Drawer` (Sheet) and `ConfirmationDialog` (AlertDialog) get focus trap and
  restore, inert background, Escape handling, scroll lock and exit animations from Radix.
  `dismissible={false}` blocks Escape and outside clicks while a request is pending.
- `Dropdown` and `Tooltip` are Radix popovers (portalled, collision-aware). A dropdown item's action
  runs after the menu has closed, so items can safely open dialogs.
- `Select` is a Radix select (styled list, typeahead); pass `name` to submit it with a native form.
- Variants are explicit maps (`cva` in the shadcn layer). To add one, extend the map. Don't pass
  one-off color classes from a page.

Guidelines for new components: build on tokens; accept `className` for layout only (margins,
widths), not for restyling; forward native props; give every icon-only control a `label`; check
both themes on a UI Library page.

---

## Loading, request protection and security

### Making requests

```ts
import { api } from "@/lib/api";

// reads
const { data, loading, error, refetch } = useRequest(
  (signal) => api.get<Paginated<Student>>("/students", { signal, query: { search, page } }),
  { search, page },               // key: when it changes, the previous request is aborted
);

// writes
const save = useAsyncAction((input: StudentInput) =>
  api.post("/students", input, { idempotencyKey: true }),
  { onSuccess: () => toast.success("Student saved") },
);
<Button loading={save.pending} onClick={() => save.run(form)}>Save</Button>
```

`apiRequest` (in `lib/api/client.ts`) handles:

- Cookies (`credentials: "include"`) and Laravel's CSRF flow (fetches `/sanctum/csrf-cookie`,
  sends `X-XSRF-TOKEN` on POST/PUT/PATCH/DELETE).
- Timeouts (20s) and caller cancellation via `AbortSignal`.
- Normalized `ApiError` with `status`, `errors` (Laravel 422 field errors), `retryAfterSeconds`
  (429) and helpers `isValidation`, `isRateLimited`, `isForbidden`, `fieldError("email")`.
- 401/419 anywhere → session marked expired → redirect to `/login?reason=expired&next=…`.
- Optional `Idempotency-Key` header for sensitive operations.

### Built-in protections

| Concern                     | Where |
| --------------------------- | ----- |
| Double submit / double click | `useAsyncAction` uses a synchronous lock, so a second call in the same tick is ignored; `Button loading` disables it |
| Search spam                  | `SearchInput` debounces (300ms); `useRequest` aborts superseded requests |
| Stale responses              | `useRequest` drops results from aborted requests |
| Table refreshes              | `DataTable` shows a skeleton on first load and dims rows with a progress bar on refetch |
| Long operations in dialogs   | `ConfirmationDialog` / `Modal dismissible={false}` block closing while pending |
| Open redirects               | `safeRedirectPath` only accepts same-origin relative paths for `?next=` |

> **These are UX safeguards, not security.** Anyone can call the API directly. The backend must
> enforce validation, authentication, authorization (policies), rate limiting (`throttle`
> middleware) and idempotency for sensitive operations. Never put secrets in frontend code or
> `NEXT_PUBLIC_*` variables.

---

## Authentication

### How it works

- **`AuthProvider`** asks the backend "who am I" (`GET /api/user`) on load. It exposes
  `useAuth()` → `{ status, user, login, logout, refresh, mode }`.
- **`AuthGuard`** (on `(app)`) shows a loader while checking, an error with retry if the backend is
  unreachable, or redirects to `/login?next=<path>`. Protected pages are kept inside a hidden
  `<Activity>` until the session is confirmed, so **no page code runs and no API calls fire before
  auth is known.**
- **`GuestGuard`** (on `(auth)`) sends signed-in users on to their own first page; on the other role's
  sign-in page it asks first (continue or sign out).
- **Two separate sign-in pages**: `/lecturer` (lecturer ID → `/attendance`), which shows nothing about the
  office sign-in, and `/login` (work email → dashboard), with a small link to the lecturer page. Students have none: they scan the QR code (`/student` goes to `/id-photo`).
  A lecturer account sees the Attendance menu only (`hasPermission`). `landingPath()` decides the first page.
- **Logout** asks for confirmation, calls the backend, then does a **full page load** to `/signed-out`
  ("you can close this page"), never back to a sign-in form. The student portals end the same way (`SignedOutCard`).
  This clears all client state, including pages Next.js keeps alive in memory.
- The session lives in Laravel's HttpOnly cookie. The frontend never sees or stores a token or
  password.

### Current status (be aware)

The Laravel backend **does not yet expose login/logout endpoints**, so `.env.local` uses
`NEXT_PUBLIC_AUTH_MODE=mock`. Mock mode accepts any credentials, stores a flag in `sessionStorage`,
and shows a warning banner on every page. **It provides no security.** It is forced off in
production builds; a production build always uses Sanctum.

### Backend requirements for real authentication (Laravel Sanctum SPA mode)

1. Login/logout routes (e.g. Laravel Breeze API or Fortify) at `POST /login` and `POST /logout`,
   returning 204/200 and 422 with field errors on failure. Paths are configurable in
   `src/config/app.ts` → `authConfig.endpoints`.
2. `bootstrap/app.php`: `->withMiddleware(fn ($m) => $m->statefulApi())`.
3. `.env`: `SANCTUM_STATEFUL_DOMAINS=localhost:3000`, `SESSION_DOMAIN=localhost`
   (in production, a shared parent domain such as `.example.com`), `FRONTEND_URL=http://localhost:3000`.
4. `php artisan config:publish cors`, then in `config/cors.php`: `supports_credentials => true`,
   `allowed_origins => [env('FRONTEND_URL')]`, paths including `api/*`, `sanctum/csrf-cookie`,
   `login`, `logout`.
5. Rate limit the login route (`throttle:login`) and every sensitive endpoint.
6. Set `NEXT_PUBLIC_AUTH_MODE=sanctum` (or remove it) and restart `npm run dev`.

Frontend and API must be on the same site (e.g. `app.example.com` and `api.example.com`) for the
session cookie to work.

---

## Notes on Next.js 16 specifics

- **Cache Components** is enabled. `next.config.ts` sets instant-navigation validation to
  `manual-warning`, because authenticated pages are deliberately hidden during prerender (the
  session exists only in the browser). Public, server-rendered routes can opt in with
  `export const instant = …`.
- `src/proxy.ts` (formerly middleware) is intentionally not used for auth. The session cookie
  belongs to the backend origin, and Next.js documents Proxy as unsuitable for authorization.
- `AGENTS.md`: this Next.js version differs from older docs; check `node_modules/next/dist/docs/`.
