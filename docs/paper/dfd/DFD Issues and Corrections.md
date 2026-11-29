# Lumina LMS DFD Issues and Corrections

This compares the earlier diagrams (Figure 2 and Figure 2.1 in manuscript v3) with the code on the development branch and the live Supabase schema (19 public tables, read-only check on 2026-11-29). Every issue below was confirmed in the code before it was corrected. Code references for each corrected flow are in *DFD Implementation References.md*.

## Level 0 (Context Diagram)

| # | Issue in the earlier diagram | Type | Correction |
|---|---|---|---|
| L0-1 | Users had no sign-in flow. Only system ↔ Microsoft O365 was drawn, so it was unclear who starts authentication. | Missing flow | Each role now sends a *Sign-in request*. The system sends an *Authentication request* to Microsoft 365 and receives a *Verified Microsoft identity*. Credentials never enter the system (`components/hero.tsx:30`, `app/(auth)/callback/route.ts`). |
| L0-2 | Vague labels: "self-service", "Results", "Scans", "backups". | Terminology | Every label now names the actual data, for example *loan and return scans, fine settlements* and *archive file*. |
| L0-3 | Report and audit-log requests, and archive requests, were missing. The system produced reports and audit logs with no request. | Missing flow | Added *report and audit log requests* (Librarian) and *report, audit log and archive requests* (Super Administrator). |
| L0-4 | Super Administrator output said "backups". The system exports archived records to Excel and moves them to archive tables. It does not make backups. | Incorrect flow | Renamed to *archive file* (`app/api/admin/archive/route.ts:169`). |
| L0-5 | The SMTP output listed due-soon and overdue emails but not test emails. Level 1 had test emails. | Unbalanced | *Due-soon, overdue and test emails* at both levels (`lib/mail.ts:138,187,235`). |
| L0-6 | Missing components: permissions, announcements, FAQs, overrides, fine settlements, maintenance run, QR labels and exports. | Missing flow | Added to the role labels, matching Level 1. |
| L0-7 | "Microsoft O365" was inconsistent with "O365" in Level 1 and "0365" in the text. | Terminology | *Microsoft 365* is used everywhere. |
| L0-8 | "Email delivery status" overstated what the system receives. It only gets the send result. | Terminology | *Email send status* (a failed send is retried, `lib/notifications.ts:100-110`). |

## Level 1

| # | Issue in the earlier diagram | Type | Correction |
|---|---|---|---|
| L1-1 | Process names were nouns: "Authentication & Users", "Catalog & Holds", "Circulation & Visits", "Policies, Lifecycle & Alerts", "Analytics & Audit". | Notation | Verb phrases: 1.0 *Manage User Accounts and Access*, 2.0 *Maintain Catalog and Inventory*, 3.0 *Process Reservations*, 4.0 *Process Circulation and Fines*, 5.0 *Record Library Attendance*, 6.0 *Maintain Policies and Announcements*, 7.0 *Send Notifications and Reminders*, 8.0 *Generate Reports and Archive Records*. |
| L1-2 | Nine double-headed arrows to data stores, with mixed labels such as "Users & cards", "Rules & audit entries", "Copy status & holds", "Loans & visits", "Categories & expired holds". | Notation | Every arrow now carries one direction only, with separate read and write flows. The diagram has no bidirectional arrows. |
| L1-3 | Data stores were grouped by table, not by subject. D4 "Policies, Alerts & Audit" mixed three unrelated stores, D3 mixed loans with attendance, and D2 mixed reservations with the catalog. | Data store design | There are now eight logical stores: D1 User Accounts, D2 Catalog and Inventory, D3 Reservations, D4 Loans and Fines, D5 Attendance Records, D6 Library Policies, D7 Notifications, D8 Audit Trail. The table mapping is in the references file. |
| L1-4 | Decomposition mixed unrelated work. Reservations sat inside the catalog process, attendance inside circulation, and one process covered policies, archiving, the annual reset and alerts. | Decomposition | Reservations, attendance and notifications are now separate processes. The annual reset moved to 1.0 because it changes account status. Archiving moved to 8.0 because it reads and exports records. |
| L1-5 | Library Staff → 1.0 "Profile setup". Onboarding is only for Patron accounts (`lib/auth/permissions.ts` `needsOnboarding`), and staff are promoted patrons. | Incorrect flow | Removed. Library Staff sends only a sign-in request to 1.0. |
| L1-6 | Librarian and Super Administrator sent data to 1.0 but got nothing back (gray area). | Gray hole | Added *Access status, user records* back to both. |
| L1-7 | 5.0 Analytics & Audit gave output with no request flow. Archiving had no cutoff input. | Missing flow | Added *Report, audit log requests* and *Report, audit, archive requests* into 8.0. |
| L1-8 | Overdue emails were missing at Level 1, and test emails were missing at Level 0. | Unbalanced | Both levels now carry *due-soon, overdue and test emails*. |
| L1-9 | No notices were written by circulation, reservations or attendance. The code writes borrowed, returned, reservation-ready and time-in/out notices. | Missing flow | Added 3.0, 4.0 and 5.0 → D7 Notifications. 7.0 reads D7 and delivers to all four roles. |
| L1-10a | Users' profile photo changes and marking notifications read or cleared were missing. | Missing flow | Each role's input to 1.0 includes the photo (`lib/actions/profile.ts`). Each role sends *read and cleared notices* to 7.0, which writes read flags to D7 (`hooks/use-notifications.ts:203-242`). |
| L1-10 | Overdue marking, reminder flags, reservation expiry and the auto time-out of forgotten attendance sessions were missing or hidden in "Reminders & archived records". | Missing flow | 7.0 → D4 *Reminder flags, overdue status*. 3.0 handles expiry and 5.0 handles the auto time-out, both triggered by the daily schedule (noted in the legend). |
| L1-11 | Mixed terms: holds, reservations; alerts, notices, notifications; visits, attendance; O365, Microsoft O365. | Terminology | One term each: *reservation*, *notification*, *attendance*, *Microsoft 365*. |
| L1-12 | Data stores were drawn as closed boxes. | Notation | Gane and Sarson open-ended store: closed on the ID side, open on the far side. |

## Verified and kept

- The external entities are correct and complete: Patron, the three staff roles (drawn as one entity, *Library Personnel*, for readability; see below), Microsoft 365, Book Metadata Services (Google Books and Open Library), and Email (SMTP) Service.
- The ISBN lookup and metadata/cover flows to 2.0 are correct.
- The patron's library card output from 1.0 is correct.

## Documented, not drawn (with reason)

| Item | Reason |
|---|---|
| Quick Demo Access (`app/api/demo-login`, `demo_accounts`) | Temporary evaluation login. Kept out by decision, since the paper is Microsoft 365 only. |
| `checkout_idempotency`, `return_idempotency`, `ui_preferences` tables | Technical guards and per-user screen settings. They are not library data, so they are not logical data stores. |
| Public `/book/[id]` page | Not linked from anywhere in the app and not part of the designed functions. A guest entity would have to be invented for it. |
| Simple view requests (for example a patron opening My Borrowing) | Shown only as the resulting output, which is the usual DFD convention for inquiries. Both levels follow it, so balancing holds. |
| Staff reserving or borrowing for themselves | Personnel borrow as patrons. The Patron entity stands for any account holder acting as a borrower. |
| Reserving on behalf of another user | The API allows it (`app/api/circulation/reservations/route.ts`), but no screen uses it (`components/common/ReserveTitleButton.tsx` never sends `userId`). |
| Daily scheduler (Vercel Cron, `/api/cron`) | A temporal event, not an external entity. It is noted in the Level 1 legend. |

## Readability revision (after the first correction)

| # | Issue | Correction |
|---|---|---|
| R-1 | With 109 arrows, the Level 1 text printed at about 5.3 pt on a letter page, too small to read. | Library Staff, Librarian and Super Administrator are drawn as one entity, *Library Personnel*. Their data flows are the same kinds of data; what differs is permission, which is an access rule, not a data flow. Role limits are listed in the balancing matrix. Level 1 now has 73 arrows and prints at about 7 pt. |
| R-2 | Six thin D6 Library Policies read lines crossed the figure. | Stated in the figure note instead of drawn, and listed in the matrix. |
| R-3 | Losing the per-role detail. | The full per-role version (109 flows, each with its code reference) is kept in the matrix as the *Detailed flow catalogue*. |

Level 0 was updated to match (10 flows). Balancing was re-checked with 0 errors.
