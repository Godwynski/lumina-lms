# Lumina LMS DFD Validation Report

**Date:** 2026-11-29
**Scope:** Figure 2 (Level 0 Context Diagram) and Figure 2.1 (Level 1 DFD) of the Capstone 2 manuscript.
**Source of truth:** the application code on the development branch and the live Supabase schema, checked read-only (19 public tables). The app and the database were not changed.

## 1. Method

1. **Analysis.** The analysis covered roles and permissions (`lib/auth/permissions.ts`, `withAuthApi` role lists, `createSafeAction` options), all API routes, all server actions, the database triggers and RPCs in `supabase/schema_clean_install.sql`, the daily cron job (`vercel.json`, `/api/cron`), and the outbound integrations (Microsoft 365 OAuth, Google Books and Open Library, SMTP).
2. **Audit.** The v3 diagrams were checked against that analysis. See *DFD Issues and Corrections.md*.
3. **Single source.** Both diagrams are drawn from one model file (`source/model.py`). Each flow in it carries its code reference. The drawings, the balancing matrix and the automatic checks all come from that file, so they cannot drift apart.
4. **Automatic checks.** These run on every build (`source/check.py`):
   - every process has at least one input and one output (no black holes or miracles)
   - every flow has a process at one end (no entity↔store, store↔store or entity↔entity flows)
   - every Level 1 flow that touches an external entity maps to exactly one Level 0 flow with the same entity and direction
   - every Level 0 flow has at least one Level 1 flow
   - every data store is both read and written
   - there are no duplicate flows
   - Result: **0 errors**.
5. **Independent review.** Three separate reviewers checked the work: (a) implementation accuracy against the code, (b) DFD notation and Level 0/Level 1 balancing, and (c) visual readability. Their findings were compared and resolved, as described below.

## 2. Final structure

- **External entities (5):** Patron, Library Personnel (Library Staff, Librarian and Super Administrator), Microsoft 365, Book Metadata Services, Email (SMTP) Service.
- **Level 1 processes (8):**
  - 1.0 Manage User Accounts and Access
  - 2.0 Maintain Catalog and Inventory
  - 3.0 Process Reservations
  - 4.0 Process Circulation and Fines
  - 5.0 Record Library Attendance
  - 6.0 Maintain Policies and Announcements
  - 7.0 Send Notifications and Reminders
  - 8.0 Generate Reports and Archive Records
- **Data stores (8, logical):** D1 User Accounts, D2 Catalog and Inventory, D3 Reservations, D4 Loans and Fines, D5 Attendance Records, D6 Library Policies, D7 Notifications, D8 Audit Trail.
- **Flows:** Level 0 has 10 flows, one in and one out per entity. Level 1 has 73 flows, all one-directional. 31 of them touch an external entity and decompose the 10 Level 0 flows; the balancing matrix lists all of them.
- **Readability revision (same day):** the first corrected Level 1 had 109 arrows and printed at about 5.3 pt. The three staff roles are now one entity, *Library Personnel*, because a DFD models data, not access rights; what each role may do is listed in the *Role limits* column of the balancing matrix. The routine reads of D6 Library Policies by 1.0, 3.0, 4.0, 5.0, 7.0 and 8.0 are stated in the figure note instead of drawn. No process, store or kind of data was removed. The full per-role version (109 flows) is kept as the *Detailed flow catalogue* sheet and section of the balancing matrix.

## 3. Reviewer findings and resolution

| Reviewer | Finding | Decision | Evidence |
|---|---|---|---|
| Notation and balancing | Level 0 was missing *fine settlements* (Librarian and Super Administrator), *exports and QR labels*, *FAQs* and *analytics* to the Super Administrator. | Fixed. These are now in the Level 0 labels and in the Level 1 flows. | balancing matrix |
| Notation and balancing | "Reminder run" at Level 1 against "maintenance" at Level 0, and "borrowing logs" at Level 1 only. | Fixed. One term each: *maintenance run*, *circulation/attendance results and logs*. | – |
| Notation and balancing | 8.0 was named "Generate Reports and Audit Logs", but 8.0 only reads the audit trail and it also archives records. | Renamed to *Generate Reports and Archive Records*. | `app/api/admin/archive/route.ts` |
| Notation and balancing | 3.0 and 5.0 update stores on a schedule with no visible trigger. | Fixed. A legend line names the daily schedule as a temporal event, which is the textbook treatment, not an entity. Expiry notices are given only to 3.0. | `vercel.json`, `lib/notifications.ts:34` |
| Notation and balancing | Weak verb "Manage" in 6.0. | 6.0 renamed *Maintain…*. 1.0 keeps *Manage*, which is still a valid verb phrase. | – |
| Implementation | 2.0 reads reservations and loans, marks an open loan LOST, and promotes reservations when a copy is recovered. | Fixed. Added D3↔2.0, D4↔2.0 and 2.0→D7. | `change_book_copy_lifecycle`, `recover_book_copy` (schema) |
| Implementation | Users mark notifications read and clear them. | Fixed. Each role now sends *read and cleared notices* to 7.0, and 7.0 writes read flags to D7. | `hooks/use-notifications.ts:203-242` |
| Implementation | Profile photo changes by every role. | Fixed. Added to each role's 1.0 input. | `lib/actions/profile.ts:10,65` |
| Implementation | Report generation is audited, and reports read the fine rate. | Fixed. 8.0→D8 is now *Report, archive audit entries*, and D6→8.0 is *Fine rate*. | `lib/actions/reports.ts:241,266` |
| Implementation | Every role can also search, reserve and view its own loans and attendance. | Documented in the legend: Patron stands for any account holder acting as a borrower. Drawing those flows for every role would add about 20 duplicate arrows with no new data. | `components/layout/ProtectedNav.tsx:88-92` |
| Implementation | Overdue status is set by the scheduled job in 7.0. | Kept in 7.0. Marking a loan overdue and sending the overdue notice are one step in the code: the row is claimed, then the notice is sent, and the change is rolled back if sending fails. | `lib/notifications.ts:151-205` |
| Implementation | Library Staff can condone fines, with remarks required. | Correct in the diagram (*fine settlements*). Note for the paper: staff can mark fines Paid or Condoned. | `lib/actions/history.ts:315-458` |
| Readability | Stores on the left looked cut off because arrows started at the open end. | Fixed. Left-side stores are mirrored, so the closed ID side faces the arrows. | – |
| Readability | Arrows met the rounded process corners, labels sat too close to their lines, and duplicate marks were small. | Fixed. Bands got bottom padding, the gap between label and line is larger, and the duplicate diagonal and store bar are bigger. | – |
| Readability | The Level 0 right side showed the response above the request. | Fixed. The request is now on top. | – |

Disagreements between reviewers: none conflicted directly. The one judgment call was the length of the Level 0 labels. Balancing needs every Level 1 component to be named at Level 0, so the role labels stay as lists and the left label lane was widened to keep them at four lines or fewer.

## 4. Verified against the code (key points)

- **Sign-in:** Microsoft 365 only (`provider: "azure"`). The sign-up trigger accepts only `@alabang.sti.edu.ph` accounts and creates a PENDING profile and library card. Demo login exists in the code but is excluded by decision.
- **Account changes:** Librarians approve or deactivate accounts and edit profiles. Only the Super Administrator changes roles, permissions, suspension and archiving, and runs the annual reset (`app/api/users/route.ts`, `app/api/admin/annual-reset`).
- **Library Staff permissions:** Library Staff modules are permission-gated (`manage_circulation`, `manage_attendance`, `manage_inventory`). Inventory is read-only for staff.
- **Overrides:** borrowing-block overrides are limited to the Librarian and Super Administrator (`lib/actions/circulation.ts:289`).
- **Reports:** analytics, the Report Builder and audit logs are limited to the Librarian and Super Administrator (`lib/auth/report-access.ts`). Librarians do not see Super Administrator audit entries.
- **Super Administrator only:** the lifecycle tasks (annual reset, archive, maintenance run, test email).
- **Attendance:** attendance writes no audit entries, so there is no 5.0→D8 flow.

## 5. Known limits (stated, not hidden)

- **Text size:** on a portrait letter page, Level 1 text prints at about 7 pt (up from 5.3 pt). Reaching 9 pt would need about 40 arrows, which means leaving out real flows such as audit entries and notices, so that was not done. The PNG is 600 dpi or more at print size and the SVG is vector, so both stay sharp when zoomed.
- **D6 reads not drawn:** stated in the figure note and listed in the matrix (sheet *Data stores*).
- **Simple view requests** (opening a list) are shown only as their output, which is the usual convention, applied the same way at both levels.
- **Not drawn, with reasons in the issues list:** the unlinked public `/book/[id]` page, reserving on behalf of another user (no screen uses it), and the technical tables.

## 6. Paper follow-ups (outside the figures)

- The text near Figures 2 and 2.1 should use the same process names and data store names.
- REQ063 still says Library Staff can use the Report Builder. The code limits it to the Librarian and Super Administrator.
- The narrative should say that Library Staff with circulation permission can mark fines Paid or Condoned (remarks required).

## 7. Verdict

Both diagrams match the implemented system, follow Gane and Sarson notation, and are balanced: every one of the 10 Level 0 flows decomposes into Level 1 flows with the same entity and direction. No black holes, miracles, gray holes, bidirectional arrows or illegal connections remain.
