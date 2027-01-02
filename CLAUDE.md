# Reg System — Project Engineering Guide

University Student Registration System covering students, scholarships, examinations, ID cards, and monthly reports.

## 1. Project Architecture

### Backend
- `backend/`: Laravel 12 API.
- Authentication: Laravel Sanctum (session-based authentication).
- Local database: SQLite (`backend/database/database.sqlite`).
- Follow existing Laravel conventions and project architecture.

### Frontend
- `frontend/`: Next.js 16 App Router, React 19, TypeScript, Tailwind CSS v4, shadcn/ui.
- Next.js 16 has breaking changes. Before writing or changing Next.js code, read:
  - `frontend/AGENTS.md`
  - Relevant documentation in `frontend/node_modules/next/dist/docs/`
- Feature-specific code belongs in `frontend/src/features/<module>/`.
- Import UI components from `@/components/ui`.
- Import icons from `@/components/icons`.
- `frontend/README.md` contains the design system and public pages table.

### General Architecture Rules
- Keep frontend and backend responsibilities clearly separated.
- Frontend handles presentation, user interaction, and client-side experience.
- Backend handles business rules, authorization, validation, database operations, and data integrity.
- Never trust frontend validation alone.
- Follow existing patterns before introducing new architecture.
- Do not introduce unnecessary dependencies or architectural layers.

---

## 2. Development Commands

| Location | Command | Purpose |
|---|---|---|
| backend | `php artisan serve` | Start API at localhost:8000 |
| backend | `composer test` | Run PHPUnit Feature tests |
| frontend | `npm run dev` | Start frontend at localhost:3000 |
| frontend | `npm run build` | Production build and type check |
| frontend | `npm run lint` | ESLint |

### Available Artisan Commands

Defined in `backend/routes/console.php`:

- `students:import`
- `students:clear [--permanent]`
- `students:restore {batch} [--from=] [--to=] [--dry-run]` (brings a batch back from Deleted; only IDs starting with 00, never a second copy of an active student)
- `students:purge-deleted {batch} | --all [--from=] [--to=] [--dry-run]` (permanently removes only students already in Deleted, never active ones; keeps those with letters, requests, contracts, attendance, scores or a campus transfer)
- `students:pad-ids [--dry-run]` (adds the missing 00 to short IDs; also fixes short IDs in exams, sign-ins, phone links, certificates and class-only students; merges a short record into the one with 00, a retake of a semester already there becomes a Retake & Add Subject line)
- `students:photos-check [--clear-missing]`
- `students:deploy-check [--limit=30]` (read-only: ID+Major+Batch clashes, what a permanent clear deletes, students changed after import)
- `students:fill-names [--dry-run] [--include-long] [--review=file.csv]` (blank surname/given name from the full name; names of 3+ words are only listed unless `--include-long`)
- `reports:snapshot`
- `reports:year-one-record` (scheduled 23:50; keeps today's Year 1 payment board)
- `reports:daily-telegram` (scheduled 21:00 Phnom Penh; sends only while switched on for a recipient on the Daily Record page, once a day)
- `logs:prune [--days=365] [--all] [--dry-run]` (sign-in lines only by default; `--all` also removes students' Change log history)
- `setup:export`
- `setup:import`
- `attendance:import-sheets {folder} [--dry-run] [--report=file.csv]` (classes and marks from a folder of lecturers' attendance workbooks; the report lists every correction and refusal)
- `permissions:sync`
- `telegram:webhook {url}` (connects the bot to this server so parents can receive report cards; `--remove` undoes it)
- `admin:create`
- `security:check` (read-only: unsafe settings and default passwords; run on production after a deploy)

Before running destructive commands, understand their consequences and confirm the intended environment.

---

## 3. Critical Business Rules

These rules represent actual registrar business logic. Never change them based on assumptions.

### Student Registration
- One registration = Student ID + Major + Batch (DB unique index, soft-deleted rows included). The Status column (New/Old) is NOT part of it.
- Same ID in another Major, or in another Batch (re-joiner), is a separate registration.
- Same ID + Major + Batch: compare semesters. A semester filled twice is rejected; different semesters are combined into the one record (in the same file, or a later file in create mode). Logic: `StudentDuplicates`, `StudentImporter::importRow`.
- Preserve this duplicate-detection behavior.

### Unpaid / Paid Classification
- A student is Unpaid only when their current semester status is `Unpaid`, matching the registrar's Excel data.
- `PAID From ACC` represents the payment plan (Semester / Yearly), NOT the student's payment status.
- A blank `PAID From ACC` does NOT mean Unpaid.
- Active statuses: `active`, `re_enrolled`, `campus_move_in`, `unpaid`, `transferred`.
- `Transferred` = transferred IN from another school, so it is Active (registrar confirmed 2026-12-17).
- Paid = Active minus Unpaid.
- Status codes are defined in `config/students.php`:
  - `monthly_report.active`
  - `monthly_report.unpaid`
- Never use `paid_option_id` to calculate Unpaid/Paid statistics.

### Report screens, asked for 2026-12-31
- Add Subject and Retake Subject are optional: never part of the main figures.
- Batches before `monthly_report.detail_from_batch` (B21) are folded away in by-batch tables until asked for; totals still include them.
- The report menu has two entries with tabs (2026-12-31): "Monthly Reports" (Monthly Report, Management Summary, Student Report, Monthly Statistics, Trends, Segmentation) and "Faculty & Major" (Faculty Report, Detail by Major, Students by Class). "Students by Year" was merged into the Faculty Report. A faculty has one colour on every report (`EnrollmentByYear::facultyColours`).
- Printed "Students by Class" (`/monthly-report/classes/print`, 2027-01-02), laid out as the registrar's sheet: there ACTIVE + UNPAID = TO, so ACTIVE leaves Unpaid out (on screen Active includes them). Batches before `detail_from_batch` are off by default but stay in the totals; ticking batches prints and totals only those. No office stamp is drawn: a space is left to sign and stamp.
- Student Report (2027-01-02, replaces the 2026-12-26 New rows): "Active" means paid (Unpaid is not inside it, as a row of its own). New total = Transferred + Re-enrolled + Campus move in of that month; first registrations are not in it. The two total rows read "New total (this month)" and "New drop (this month)" (the leaving rows, Graduated included). Same on the dashboard, print and Excel (`StudentReport::movements`).
- Management Summary (`/monthly-report/management`, `ManagementSummary`, 2027-01-02): a page for each campus with students, then all campuses. Saved months only, same movements as the Student Report. Current includes Unpaid; New drop = move out, deferred, dropout (Graduated is not in it, unlike the Student Report); Out = drop status now; In = current students who are re-enrolled, moved in or transferred; Drop % = Out ÷ (current + Out). A batch with nobody studying this month or last month (B18–B20 now) is left off the whole summary, totals too.
- "Faculty Report" (`/monthly-report/faculty`, for the Dean's Office): same source as Students by Year. Dropped = current semester has a drop status; Drop % = dropped ÷ (active + dropped) on every report, as on the registrar's monthly sheets (2027-01-01; it was ÷ active before); new students by batch = everyone registered in it. A user with `monthly-report.view` sees every faculty (there is no per-faculty access).
- Faculty Report counting (`EnrollmentByYear`, live from the main list): a semester counts records with an active status, Dropped counts records with a drop status.
- Printed "Students by Faculty and Major" (`/monthly-report/faculty/print`, `FacultyMajorSheet`): live from the main list, one A4 landscape page per batch from B21 by study year, then who is studying now. Studying in a year = the year's first recorded semester is active; Dropped in a year = a drop status in either semester; Drop % = dropped ÷ everyone who was active or dropped that year. Blue, red for drop only; the screens say "Active", not "Studying" (2027-01-01). The Faculty Report's Excel opens with the same figures in the registrar's layout (`FacultyMajorExcel`). The printed pages can also show a saved month, beside another saved month, counted by `MonthlyReport` (`FacultyMonths::compare`); the Excel has a "By month" sheet.
- "Dean's detail" (same print page, `?layout=detail`, A3, 2027-01-02): the registrar's full sheet per campus and batch (Bachelor / Associate / total with female for Y1–Y5, Active and Dropped, shift tables, Unpaid now), then every major by shift for that batch, then all campuses, who is studying now, and one total page of every year, batch and campus. The print page filters by faculty, major, batch, campus and shift (a dean is not limited to their faculty). Same figures and Drop % rule; no overall drop rate across years.

- Segmentation Report (`/monthly-report/segmentation`, `SegmentationReport`, 2027-01-02): the ticked batches or all of them (newest by default), a sheet per campus then all campuses, or the all-campuses sheet alone; everyone registered in the batch, whatever their status. Province = place of birth (not current address), printed as just "province", first as a ranked bar chart for management; it ends with the office stamp of Monthly Statistics (asked for 2027-01-02); a province with no students is left off, and other zeros print as a dash (2027-01-02). The high schools are listed under their students' province, biggest province and biggest school first (a school's own province is not recorded, so it can appear under several). High schools with the same name are merged (asked for 2027-01-02): differences in writing by `schoolKey`, misspellings and short forms only when listed in `students.segmentation.school_names`; branches of Beltei and Sovannaphumi count as one school. Stored data is not changed.
- The Segmentation Report also counts grade 12 (Bac II) grades A–F, scholarship types and discounts, per batch on each campus sheet (asked for 2027-01-02). Every scholarship line of a student counts, once per type; types are grouped by `students.segmentation.scholarship_categories` (Ministry; Chairman, with TE LAURENT; Board, with SUY ROCHER and YONG PANHA; Lucky Draw; confirmed 2027-01-02), other types keep their own name, N1, N2, … are the scholarship exam numbers, one line "Scholarship Exam". A table shows group by % offered. A discount is one percentage however typed (asked for 2027-01-02): "0.15", "15%", "15%%", "15$" and "15% (680$)" are 15%; "$" of 100 or more is money. A fraction in the type box is read as the discount. Stored data is not changed.

### Daily Statistics, asked for 2027-01-02
- Year 1 Payment (`/monthly-report/year-one`, `YearOneBoard`): paid = Y1S1 status active and not Unpaid, Bachelor and Associate; today = Date Register is today; intakes from the student's Intake; earlier batches counted the same way unless the office typed a figure; a batch with no Year 1 record shows a dash. The board is Year 1 only and leads with the day's enrolment and the total, per campus and for all, with female students; plan and earlier years are smaller tables (asked for 2027-01-02). English only, campus names as in the student list, one column per campus; each day lists its new students by campus, shift and major. An intake with nobody is not shown; the office can type an intake's figure, each campus's name on the board and its two class start dates ("Edit board"). "Update data" reloads the figures. The figures of B21–B23, and the B24 plan and start dates, are the registrar's own (`students.year_one`); what is typed on the board (`app_settings`) wins over them. A batch's year is B24 = 2026. % = paid ÷ plan. Each day of the newest batch is kept in `year_one_records` (23:50, and when a user of all campuses opens the board): a past day shows what was saved; a day never saved is counted from Date Register with today's statuses and marked so.
- Closing a season ("Close season", asked for 2027-01-02): a user of all campuses with `monthly-report.update` ends one batch's Year 1 enrolment. Its board is frozen at that day's figures (`app_settings` `year_one_closed:{batch}`), nothing more is recorded or editable, and later years are compared with them (a typed earlier figure still wins). Students can still be registered and every other report goes on counting. "Reopen season" drops the kept figures.
- Daily Record (`/monthly-report/daily`, `DailyStatistics`): New = Date Register that day, without Unpaid and those coming in. In = re-enrolled, transferred, campus move in; Out = drop out, campus move out, deferred (not Graduated). A semester added with a status is dated by its registration date; a status changed later by the day it was saved (change log, last of that day); campus moves by the Campus Transfer dates. Lists and send time: `students.daily_statistics`.
- The Daily Record opens with big cards like the Year 1 board (asked for 2027-01-02): "New and coming in" and "Drop" apart, all campuses then every campus in use, today's figure with its categories and the month's total (a past month shows the month). The tables below are unchanged.
- "Today" panel (2027-01-02), on every report page except Daily Statistics' Year 1 Payment: that day's New / Came in / Left by batch, year and shift; opened, by batch, faculty and major with the students and an Excel download (`DailyStatistics::day`). "Studying" there is live: current semester status active.
- Telegram: totals only, no names, to one phone number or @username who has pressed Start on the office bot; set up only by a user of all campuses with `monthly-report.update`. Needs the bot token, the webhook and the server's scheduler.

### Lecturer Management (class attendance), confirmed 2026-12-26
- Only the office (`attendance.create`) sets up or changes classes and lecturer details. Lecturers take attendance and type marks and scores.
- Added to a class list automatically: `attendance.auto_statuses` (active, re-enrolled, campus move-in, unpaid). Retake Subject, Add Subject and Transferred students are added by hand by the office.
- Unpaid students stay on the list but cannot scan, and the lecturer cannot change anything for them. A refused scan is kept in `attendance_blocked_scans`, shown to the office only as a red P, and counts in no score.
- Check-in needs only the student ID plus the current QR code (no password); the report page still asks the password. One ID, one phone. A new phone or browser, or a phone linked to another ID, needs the lecturer ("Enable scan", session list) or the office. Scans are not limited. Nothing is offered for Unpaid students, and a lecturer reads "Visit Registrar's Office" and is never told the student is Unpaid (the API field is `see_office`). Confirmed 2026-12-27.
- The office can type a student who is not in the main list into a class (`students.class_only`, confirmed 2026-12-27). Such a record is hidden everywhere outside attendance by a global scope on `Student`, is part of the unique key (so the real record can still be imported), and is refused if the ID is already in the main list. The "Not in list" and "Import Excel" tabs were removed from Add students on 2026-12-27: the office picks from the main list only. The API and `class_only` records remain.
- Lecturers see only their own batches and semesters in the Academic Calendar: term and make-up start/end, public holidays and result announcements (`AcademicEventController::visibleEvents`), confirmed 2026-12-27.
- Students see the Academic Calendar of their own batch, current year and semester, and weekday / weekend shift, plus the first class day of the next semester (`PublicAcademicCalendarController`, `AcademicEvent::forSemester`), confirmed 2026-12-29. The year and semester come from `students.current_year_level` / `current_semester`, so students must be moved to the new semester (Move students) to see its dates.
- A lecturer's profile picture is not an ID card photo: JPG/PNG under 2 MB, no face or size check (confirmed 2026-12-27).
- Teaching load (confirmed 2026-12-27): a class meets on one day a week, 2 sessions; make-up and substitute days may be any weekday. A class list holds 30 sessions a semester in total, and no more days can be added after that. A lecturer may teach several classes (other shift or major), each with its own list. Numbers: `attendance.days_per_week`, `periods_per_meeting`, `sessions_per_semester`. Only a full-access Administrator (super role) may give a class more than `periods_per_meeting` sessions a day (confirmed 2026-12-28).
- Parent's Telegram (`students.parent_telegram`, phone or @username): the office only; lecturers never receive the field. A report card is sent by the office's Telegram bot (`ParentBot`, the staff alerts bot): Confirm sends the PDF, named with the student's name and ID, and it is not stored (confirmed 2026-12-28). Only a parent who contacted the bot first gets it: they press Start and share their own phone number (`telegram_contacts`, filled by `POST /api/telegram/webhook`, connected once with `telegram:webhook`). While the webhook is set, the chat-ID listing command (getUpdates) does not work. One class's attendance record is only downloaded as a PDF (with today's attendance) from the class list; the office sends it to the parent itself (confirmed 2026-12-28). History is in `parent_sends`; a report card is recorded only when Telegram accepted it.
- A disabled class (office only, confirmed 2026-12-28) keeps its list, marks and report cards, but takes no QR code, scan or new day, and the lecturer does not see it. It can be enabled again.
- Deleting a class is a soft delete, also when it already has attendance (2026-12-28): the office only, after two warnings. It disappears from every list, report card and QR scan; its list, marks and scores stay in the database with `deleted_by`. Raw queries joining `attendance_classes` must skip `deleted_at`. The same office accounts restore it from the "Deleted" tab of the class list (2027-01-02); if the same class was made again or its time clashes, they are warned first. The Audit Log keeps every add, change, disable, delete and restore of a class (area "Attendance"), limited to the reader's campuses.
- Import attendance (`LecturerSheetImporter`, confirmed 2027-01-01): the lecturers' own raw workbooks, no template of ours. On the class list ("Import attendance": a folder or files, one request per file) or with `attendance:import-sheets`. The office only, at their own campuses. A class is made from each `Att` sheet if it is not there yet. A lecturer who is not in the system: the whole sheet is refused (other spellings the registrar confirmed: `attendance.lecturer_spellings`). The student list is the truth: the ID decides, or exactly the same name with nearly the same ID; otherwise the line is refused. A missing or wrong date becomes the next class day that is not a holiday; another weekday is a make-up day. Unpaid students' marks are imported. A mark already in the system always stays. Scores are not imported.
- A day whose QR code was never shown is locked for the lecturer until the office unlocks it with a reason (`attendance_manual_unlocks`).

### Campus Transfer (`campus_transfers`, `CampusMover`), built 2026-12-30
- A student who really moves campus is moved on the Campus Transfer page, not by editing the campus: it stays one registration, now at the new campus with semester status `campus_move_in` (or `unpaid` while unpaid).
- Two steps (confirmed 2026-12-30): the old campus moves the student out (`moveOut`), the new campus registers them when they come (`register`). Between the two they are Waiting (`campus_transfers.registered_on` is null): still at the old campus with status `campus_move_out`, so Drop and not Active anywhere, on no class list. "Waiting" is only a label, not a semester status. A student who is already registered there is moved in one step (`move`, `planned_campus_id` null).
- They may register at another campus than they first said (`planned_campus_id` keeps it) and in a later semester (the one they left stays `campus_move_out`). Staff can move a student out to any campus, but register only at their own campuses. The old campus cancels the move out; the new campus undoes its registration (back to Waiting).
- The old campus counts the student as Campus Move Out (Drop) through an extra line that is not a second student (`MovedOutStudents`, `student_snapshot_rows.moved_to_campus_id`). "All campuses" counts the student once, as Active, so the campuses added together can be more than the total: never add campuses up to get the total.
- Attendance: the student leaves the old class lists on the move date (`attendance_class_students.campus_transfer_id`). The report card shows the old attendance apart (`before_transfer`). Absences (E + U) of the same subject and semester at the old campus count together with the new class for the total and the warnings (confirmed 2026-12-30, one place: `OldCampusAttendance`); the P/L/E/U marks and the attendance score stay the new class's own. After the move only the office can change the old marks.
- Only the latest transfer can be undone, while the student is still at the new campus in the semester they registered in. Saved months do not change. Moves made before 2026-12-30 have no transfer record.

### Original Certificate, confirmed 2026-12-30
- Bachelor only; a number needs all 14 details, both គល់បញ្ជីចូល and គល់បញ្ជីចេញ ticked, and Y1S1–Y4S2 paid and passed (`CertificateEligibility`). Every batch is blocked, and each letter takes a new number.
- B18 and below were already printed: check the record and record it in Outgoing Letters only. A print format is to be built for B19 onwards.

### Status Certification wording, confirmed 2027-01-02
- Three wordings (`StatusBuilder::lines`): finished (គល់បញ្ជីចេញ ticked), dropped out, or currently studying.
- Dropped out = the student's current semester status in the main list is `dropout` only, found by student ID (then batch and major). It names the last paid year and semester. Deferred and Campus Move Out have no wording of their own yet and still print as currently studying.

### Certificate Letters report (Reports menu), 2026-12-30
- Counted from the Outgoing Letters register only (`MonthlyLetters`), in Phnom Penh months. `letters.done_at` is the finish date; the `Letter` model sets it on In progress → Done and clears it on going back (the importer bulk-inserts and sets it itself).
- One letter = 1 document, a copy included. By letter type a copy counts only in a "Copy of <original>" row (`copy_of_type`), never in the original's row.
- Done excludes letters cancelled now. Imported letters with no issue date and no "created" log are left out of every count and reported separately.

### Student home page (`/home`), built 2026-12-31
- The office writes the notices, opening hours and place on the Student Home Page screen (`/student-home`, permission `student-home.*`). A notice always has a last day and disappears after it (Phnom Penh days); students see the 3 newest. Hours and place stay hidden until filled in (`OfficeInfo`).
- The absence rules come from `attendance.absence_rules`. The answers under "Need help?" (`features/student-home/home-info.tsx`) repeat rules of this file: change them together.
- It opens with the ID card sign-in (student ID + the shared password), once per phone, until Sign out. This never counts toward the 3 ID card sign-ins; opening the ID card page does (confirmed 2026-12-31). The ID card page opens with the same sign-in, remembered on the phone until Sign out, also after the tab is closed (2027-01-01); coming back does not count again. Students see that page as "Profile" (2027-01-01): ID card first, then photo and study details; the address stays `/id-photo` and every ID card rule is unchanged. It is a front door, not protection, so the page never says anything about payment or Unpaid.
- Office Telegram for students: Steung Mean Chey (campus code `SMC`) 096 8000 117, every other campus 096 8000 113 (confirmed 2026-12-31; one place: `components/public/office-contact.tsx`). Before the campus is known both are shown, except on the `/home` sign-in, which shows no number. Lecturer pages keep 113.

### ID card photos, confirmed 2026-12-27
- A photo must be at least 600x800 px, sharp, and show exactly one front-facing human face. Students and staff alike; there is no override.
- Checked in the browser (`features/id-cards/check-photo.ts`) before upload, print, PDF export and card download. The server enforces only the file type and size (`PublicPhotoController::PHOTO_RULES`).

### ID card page sign-ins, confirmed 2026-12-30
- One student ID signs in at most 3 times; the count starts again by itself 12 hours after the last sign-in (`students.portal_sign_in_limit`, `portal_sign_in_reset_hours`; one place: `PortalSignIns`). Staff can allow it sooner. A refused try does not make the wait longer.
- Changing the photo is a separate rule: once every 24 hours, except when the photo's file is missing from storage.

### Student IDs
- Newer Excel batches pad Student IDs to 7 digits (example: `0022909`).
- Older records may be unpadded.
- Missing zeros are added automatically (confirmed 2026-12-29): an ID of only 5 or 6 digits becomes 7 (`26712` → `0026712`). One rule: `StudentCode`, used by the `PadStudentCode` middleware (every `student_code` field) and `CellValue::code` (Excel). IDs with letters are kept; a new student with fewer than 5 digits is refused.
- Be careful when modifying ID matching, imports, duplicate detection, or lookup behavior.
- Never normalize Student IDs without understanding the impact on existing records and historical data.

### Excel Import Structure
- First `Y1S1` through `Y5S2` columns = semester status.
- Repeated second set = registration date/time.
- `សាលា` column = scholarship discount (e.g. `15%`, `0.3`, `720$`, `SHIFT`).
- Blank-header column after `សាលា` = scholarship type (e.g. Grade, Chairman, GOV).
- Year/Semester use Roman numerals.
- Preserve existing column mapping and import behavior unless explicitly investigating and correcting a verified issue.

### General Rule
When changing business logic:
1. Inspect the existing implementation.
2. Understand the source data.
3. Check related reports, imports, and database dependencies.
4. Identify affected workflows.
5. Test existing and new scenarios.
6. Document important business-rule changes.

Never silently change a business rule to make code simpler.

---

## 4. Public Student Pages

Public student pages require no login and use lookup by Student ID.

### Frontend
Build using:
- `@/components/public/PublicPageHeader`
- `@/components/public/StudentIdSearchForm`
- `@/components/public/SharePublicLink`
- A display-only result component in the relevant feature folder.

### Backend
- Use a rate-limited `/api/public/...` route.
- Return only information intended for public access.
- Do not expose sensitive student information.

### Language
- Khmer + English.
- Khmer is the default language.
- Every frontend text must use `t(en, km)` from `usePublicLang`.
- Backend messages must use the `SpeaksStudentLanguage` trait.

### UI
Use a mobile-app experience:
- Sticky app bar.
- Bottom action bar.
- Clear loading, empty, success, and error states.
- Responsive layouts.

### Documentation
Every new public page must be added to the "Public student pages" table in `frontend/README.md`.

---

## 5. Design & User Experience

Every page should be modern, professional, and production-ready.

Priorities:
- Clear visual hierarchy.
- Consistent spacing and typography.
- Polished cards and layouts.
- Meaningful colors and status indicators.
- Responsive and mobile-first design.
- Useful empty, loading, error, and success states.
- Consistent interactions and feedback.

### Reuse Existing Design
Use the exam module as an existing design reference:
- `ExamHero`
- `StatCard`
- `Chip`
- Tones in `frontend/src/features/exams/ui.tsx`

Do not duplicate existing components when they can reasonably be reused.

### UI Quality
- Avoid unnecessary animations and visual decoration.
- Don't sacrifice usability for appearance.
- Use appropriate skeletons and loading indicators.
- Prevent duplicate submissions and accidental repeated actions.
- Check browser rendering before considering UI work complete.

---

## 6. Core Engineering Principles

These rules apply to all new code and modifications.

- **Inspect first.** Find the related controllers, services (`backend/app/Services/`), models, components and hooks before writing code. Extend what exists; don't assume something is missing because the first file didn't show it.
- **Reuse with a real reason.** Share code that is actually repeated. Don't build abstractions for hypothetical needs or a helper for every small operation.
- **Keep the existing structure.** Controllers coordinate, services hold complex or reused business logic, components handle presentation. Don't reorganize without a strong reason.
- **Readable by the project owner months later.** Clear names, small functions. Comments explain *why*: business rules, calculations, workarounds, technical limits. No comments that repeat the code.

Example:

```php
// Read the status codes from config instead of hardcoding them: the registrar
// counts a student as Unpaid only by semester status, never by "PAID From ACC".
$config = config('students.monthly_report');
```

- **Maintainable over clever.** Business rules and status codes live in config (`config/students.php`) or one clear place, not as magic values. Don't rewrite stable working code because another version looks cleaner, and don't refactor unrelated code during feature work.

---

## 7. Error Handling & Validation

- Use `try/catch` only where an error is handled, translated, logged or cleaned up. Never swallow important exceptions or return success after a failure.
- Error messages must be useful without exposing internals.
- Registration, scholarship, payment and import writes that belong together go in one DB transaction. Watch for race conditions on duplicate registration.
- Validate everything on the backend; frontend validation is only for user experience. Check file type, MIME and size on uploads.

---

## 8. Database Standards

Database correctness is critical for this system.

- Understand existing tables and relationships before modifying schemas.
- Use migrations for structural changes.
- Never casually edit production database structures manually.
- Use foreign keys where appropriate.
- Add indexes for frequently queried columns when justified.
- Use unique constraints when compatible with actual business rules.
- Avoid unnecessary duplicate columns and redundant data.
- Use Eloquent relationships appropriately.
- Avoid N+1 query problems.
- Select only the data needed.
- Use pagination for large datasets.
- Use transactions for related operations.
- Preserve historical records where business requirements demand it.
- Understand soft deletes before modifying deletion or import logic.

### Database Changes
Before adding or modifying a migration:
1. Inspect the existing schema.
2. Check model relationships.
3. Check existing records and constraints.
4. Identify impact on imports, reports, and other modules.
5. Ensure rollback behavior is reasonable.
6. Consider production deployment and existing data.

Never use destructive migration operations without understanding their impact.

---

## 9. File & Image Storage — S3

All permanent user-uploaded images and files must use the configured S3-compatible object storage bucket.

Do not rely on application-local storage for permanent uploads.

### Rules
- Use Laravel's Storage abstraction and the configured filesystem disk.
- Follow the existing `STUDENT_PHOTO_DISK` configuration for student photos.
- Do not hardcode bucket names, credentials, or storage URLs.
- Never expose AWS credentials or secret keys to frontend code.
- Store file keys/paths and relevant metadata in the database, not the file binary itself.
- Use unique filenames to prevent accidental overwrites.
- Validate file type, MIME type, and file size.
- Use private storage for sensitive student documents and files.
- Use signed URLs or authorized backend access for private files.
- Use public access only for assets intentionally designed to be public.
- Handle upload, replacement, and deletion failures.
- Avoid orphaned files when database operations fail.
- Use optimized image versions or thumbnails when useful.
- Use CDN delivery for public images when justified.

### Upload Workflow
Consider the relationship between database and storage operations.

For example:
1. Validate the upload.
2. Upload to the configured bucket.
3. Save the storage key in the database.
4. If database persistence fails, clean up the uploaded file.
5. When replacing a file, don't delete the old file until the new file is successfully stored and its database reference is updated.

Do not assume database transactions automatically roll back S3 operations.

### Production Warning
- `STUDENT_PHOTO_DISK` must point to the bucket disk.
- Local storage is wiped on every deployment.
- Current disks use `'throw' => false`, meaning failures may be silent.
- Run `php artisan students:photos-check` before modifying student photo storage logic.
- Keep `league/flysystem-aws-s3-v3` at `^3.29` or newer. Version 3.0.0 crashes on Laravel 12.

Never silently change existing storage configuration.

---

## 10. Security

Student information is sensitive.

- Every protected endpoint checks auth and permissions on the backend, using the existing role/permission system (`config/permissions.php`, `permissions:sync`). Hiding a button is not security.
- Public endpoints are rate-limited and return only what is meant to be public.
- Never put passwords, tokens, secrets or student personal data in logs, API responses or client code. Never commit `.env`.
- Inspect the existing Sanctum setup and middleware before changing auth or permissions.

---

## 11. API & Frontend Integration

- Keep API responses consistent with existing conventions; correct HTTP status codes; paginate large lists; don't return fields the page doesn't need.
- Frontend: reuse the API client in `frontend/src/lib/api`; no `any` without a clear reason; prevent double submissions; follow Next.js 16 Cache Components conventions and keep server/client boundaries clear.
- Don't add dependencies without a clear need.

---

## 12. Testing & Quality Assurance

- Backend: `composer test`. Cover the cases that matter here: duplicate registration, unauthorized access, invalid input, and business-rule edge cases (Unpaid, padded IDs, soft-deleted rows).
- Frontend: `npm run lint` and `npm run build`; check the browser for UI changes.
- Before finishing, review the diff for unrelated changes and report anything not tested. Never claim tests passed if they were not run.

---

## 13. Production & Deployment

The production environment uses Laravel Cloud.

### Request Flow

Browser → Next.js site → `/backend` rewrite proxy (`BACKEND_PROXY_URL`) → Laravel.

### Important Constraints
- There is no queue worker.
- Long requests must stay below the proxy timeout (`experimental.proxyTimeout` in `next.config.ts`).
- Batch database queries.
- Never execute one query per imported row.
- Student import processes approximately 1,000 rows per file in one batch.
- Consider request duration and memory usage for large operations.

### Student Deletion
- `students:clear` without `--permanent` only soft-deletes records.
- Soft-deleted rows still block re-import.
- Understand this behavior before modifying deletion or import logic.

### Deployment
Before deployment-related changes:
- Check environment variables.
- Check storage configuration.
- Check migration safety.
- Check external dependencies.
- Check production compatibility.
- Avoid assuming local development behavior is identical to production.

---

## 14. Git & Change Management

- Inspect the current Git status before making substantial changes.
- Never overwrite unrelated user changes.
- Don't reset, discard, or revert user work without explicit approval.
- Keep changes focused on the requested feature or fix.
- Avoid unnecessary modifications across unrelated modules.
- Use meaningful commit messages when committing.
- Do not commit secrets, generated files, or unnecessary build artifacts.

When fixing a bug, identify its root cause rather than repeatedly patching symptoms.

---

## 15. Development Workflow — Mandatory

Follow this workflow for every meaningful feature or bug fix.

### Step 1: Understand
- Understand the requested outcome.
- Identify the affected modules.
- Inspect existing implementation.
- Read relevant documentation.
- Identify business rules and dependencies.

### Step 2: Plan
Briefly explain:
- What needs to change.
- Which existing files/components can be reused.
- Which files need modification or creation.
- Potential risks or side effects.

For small, straightforward fixes, skip lengthy planning and proceed directly.

### Step 3: Implement
- Extend existing implementations where possible.
- Reuse existing components and utilities.
- Keep code organized and readable.
- Add meaningful comments for complicated logic.
- Follow security and error-handling standards.
- Avoid unrelated refactoring.
- Do not introduce unnecessary dependencies.

### Step 4: Verify
- Run relevant tests.
- Check lint and build when appropriate.
- Check browser behavior for UI changes.
- Verify affected business workflows.
- Review the final changes.

### Step 5: Report
At the end, provide a concise summary:

1. What was changed.
2. Which files were modified or created.
3. Important implementation decisions.
4. Tests and checks performed.
5. Known limitations or remaining issues.

Never claim something is completed when it has not been verified.

---

## 16. Working Principles

These are the most important principles. Follow them throughout the project.

1. **Understand before coding.** Never blindly modify files.
2. **Reuse before rebuilding.** Check existing implementations before creating new ones.
3. **Build for realistic future needs.** Make reusable solutions when there is a genuine reason.
4. **Keep it simple.** Avoid overengineering and unnecessary abstractions.
5. **Readable over clever.** Code must be understandable by the project owner.
6. **Document important logic.** Explain why complicated code and business rules exist.
7. **Protect existing functionality.** Never break working features to implement another feature.
8. **Security first.** Especially when handling student information and permissions.
9. **Verify before claiming success.** Run relevant tests and inspect actual results.
10. **Think about the entire system.** A change in one module may affect imports, reports, scholarships, examinations, and other modules.

### Final Engineering Philosophy

Build solutions that work reliably in the real world.

Write code that solves today's actual problems, is easy to understand and maintain tomorrow, and can be extended when the university's requirements grow.

Do not rebuild what already works. Do not overcomplicate what can be simple. Do not sacrifice maintainability for speed.

The objective is not to write the most code or the most sophisticated architecture.

**The objective is to build a reliable system that the project owner can understand, maintain, and confidently grow.**