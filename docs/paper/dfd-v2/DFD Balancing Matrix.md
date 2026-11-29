# Lumina DFD Balancing Matrix (v2)

Level 0: 1 process, 7 external entities, 13 composite flows. Level 1: 7 processes, 8 data stores, 69 flows (29 to or from entities). Checks: all passed.

Higher roles inherit lower-role flows (Super Admin > Librarian > Library Staff, lib/auth/permissions.ts ROLE_RANKS), so each flow is drawn from the lowest role allowed to make it.

## 1. Level 0 to Level 1 balancing

| Level 0 flow | Entity | Direction | Level 1 flows (process) |
| --- | --- | --- | --- |
| Profile details, catalog search, reservation request | Patron | into system | E1 Profile details (1.0); E3 Catalog search (2.0); E5 Reservation request (3.0) |
| Account status and library card, book details, reservation status, loan history and fines, notifications | Patron | out of system | E2 Account status and library card (1.0); E4 Book details (2.0); E6 Reservation status (3.0); E7 Loan history and fines (4.0); E8 Notifications (6.0) |
| Inventory query, circulation transaction, card scan | Library Staff | into system | E14 Inventory query (2.0); E16 Circulation transaction (4.0); E18 Card scan (5.0) |
| Inventory list, transaction result, attendance log | Library Staff | out of system | E15 Inventory list (2.0); E17 Transaction result (4.0); E19 Attendance log (5.0) |
| Account approval and updates, catalog changes, announcement, policy settings and report request | Librarian | into system | E20 Account approval and updates (1.0); E22 Catalog changes (2.0); E24 Announcement (6.0); E25 Policy settings and report request (7.0) |
| User list, catalog export, reports and audit logs | Librarian | out of system | E21 User list (1.0); E23 Catalog export (2.0); E26 Reports and audit logs (7.0) |
| Role, permission and annual reset, archive request | Super Admin | into system | E27 Role, permission and annual reset (1.0); E28 Archive request (7.0) |
| Archive summary | Super Admin | out of system | E29 Archive summary (7.0) |
| Verified identity | Microsoft 365 | into system | E10 Verified identity (1.0) |
| Sign-in request | Microsoft 365 | out of system | E9 Sign-in request (1.0) |
| Book metadata and cover | Book Metadata Services | into system | E12 Book metadata and cover (2.0) |
| ISBN query | Book Metadata Services | out of system | E11 ISBN query (2.0) |
| Reminder email | Email Service | out of system | E13 Reminder email (6.0) |

## 2. Level 1 flow catalogue

| ID | From | To | Data flow | Code reference |
| --- | --- | --- | --- | --- |
| E1 | Patron | 1.0 Manage User Accounts | Profile details | lib/actions/onboarding.ts submitOnboarding; lib/actions/profile.ts |
| E2 | 1.0 Manage User Accounts | Patron | Account status and library card | app/(auth)/callback; api/my-card; profile page |
| E9 | 1.0 Manage User Accounts | Microsoft 365 | Sign-in request | login page (Supabase Auth, Azure provider) |
| E10 | Microsoft 365 | 1.0 Manage User Accounts | Verified identity | app/(auth)/callback/route.ts; handle_new_user() |
| E20 | Librarian | 1.0 Manage User Accounts | Account approval and updates | app/api/users PATCH (MANAGER_ROLES) |
| E21 | 1.0 Manage User Accounts | Librarian | User list | lib/actions/users.ts; users pages |
| E27 | Super Admin | 1.0 Manage User Accounts | Role, permission and annual reset | api/users (permissions super_admin only); api/admin/annual-reset |
| I1 | D1 User Accounts | 1.0 Manage User Accounts | Account record | profiles, library_cards reads |
| I2 | 1.0 Manage User Accounts | D1 User Accounts | Updated account | handle_new_user(); api/users PATCH; annual_student_reset() |
| I3 | 1.0 Manage User Accounts | D8 Audit Trail | Audit entry | lib/audit.ts logAuditActivity (users, onboarding, profile) |
| E3 | Patron | 2.0 Maintain Catalog | Catalog search | student-catalog page; lib/actions/public-catalog.ts |
| E4 | 2.0 Maintain Catalog | Patron | Book details | student-catalog/[id]; (public)/book/[id]; reservations.getBookAvailabilityStatus |
| E11 | 2.0 Maintain Catalog | Book Metadata Services | ISBN query | lib/isbn-lookup.ts lookupISBN |
| E12 | Book Metadata Services | 2.0 Maintain Catalog | Book metadata and cover | lib/isbn-lookup.ts (Google Books, Open Library) |
| E14 | Library Staff | 2.0 Maintain Catalog | Inventory query | inventory page (getCatalogStaff allowAssistants, manage_inventory) |
| E15 | 2.0 Maintain Catalog | Library Staff | Inventory list | inventory page; api/upload (cover upload) |
| E22 | Librarian | 2.0 Maintain Catalog | Catalog changes | actions/catalog/books.ts, copies.ts, import-export.ts; api/admin/categories |
| E23 | 2.0 Maintain Catalog | Librarian | Catalog export | import-export.ts export; api/catalog/export |
| I4 | D2 Catalog | 2.0 Maintain Catalog | Catalog record | books, book_copies, categories reads |
| I5 | 2.0 Maintain Catalog | D2 Catalog | Updated catalog | create_book_with_acquisition, copies, import jobs |
| I6 | 2.0 Maintain Catalog | D8 Audit Trail | Audit entry | import-export.ts, api/admin/categories audit |
| E5 | Patron | 3.0 Process Reservations | Reservation request | app/api/circulation/reservations POST; reservations.cancelReservation |
| E6 | 3.0 Process Reservations | Patron | Reservation status | reservations.getMyReservations; reservations GET |
| I7 | D2 Catalog | 3.0 Process Reservations | Copy availability | create_reservation_atomic reads book_copies |
| I8 | D3 Reservations | 3.0 Process Reservations | Reservation queue | reservations reads |
| I9 | 3.0 Process Reservations | D3 Reservations | Reservation record | create_reservation_atomic; release_copy; expiry in runMaintenanceTasks |
| I10 | D7 Library Policies | 3.0 Process Reservations | Hold rules | system_settings hold_expiry_days |
| I11 | 3.0 Process Reservations | 6.0 Send Notifications | Reservation notice | release_copy inserts READY notification; expiry notice |
| I12 | 3.0 Process Reservations | D8 Audit Trail | Audit entry | reservations route logAuditActivity |
| E7 | 4.0 Process Circulation | Patron | Loan history and fines | lib/actions/history.ts getBorrowingHistory |
| E16 | Library Staff | 4.0 Process Circulation | Circulation transaction | circulation.resolveScan, checkoutBook, returnBook; history.settleBorrowingFine |
| E17 | 4.0 Process Circulation | Library Staff | Transaction result | circulation.ts results (due date, fine) |
| I13 | D1 User Accounts | 4.0 Process Circulation | Borrower status | circulation.ts profiles, library_cards |
| I14 | D2 Catalog | 4.0 Process Circulation | Copy details | book_copies read in resolveScan |
| I15 | 4.0 Process Circulation | D2 Catalog | Copy status | process_qr_checkout / process_qr_return update book_copies |
| I16 | D4 Borrowing Records | 4.0 Process Circulation | Loan record | borrowing_records read |
| I17 | 4.0 Process Circulation | D4 Borrowing Records | New or returned loan | process_qr_checkout, process_qr_return, settleBorrowingFine |
| I18 | D7 Library Policies | 4.0 Process Circulation | Loan and fine rules | system_settings loan_period_days, max_borrow_limit, overdue_fine_per_day |
| I19 | 4.0 Process Circulation | 3.0 Process Reservations | Returned copy | process_qr_return -> release_copy (next hold READY) |
| I20 | 4.0 Process Circulation | D8 Audit Trail | Audit entry | circulation.ts logAuditActivity |
| E18 | Library Staff | 5.0 Record Attendance | Card scan | attendance.recordAttendanceByCard |
| E19 | 5.0 Record Attendance | Library Staff | Attendance log | attendance.getAttendanceHistory |
| I21 | D1 User Accounts | 5.0 Record Attendance | Card owner | attendance.ts library_cards, profiles |
| I22 | D5 Attendance | 5.0 Record Attendance | Open visit | attendance read (open time-in) |
| I23 | 5.0 Record Attendance | D5 Attendance | Time in and out | attendance insert/update; auto_checkout_forgotten_attendance |
| I24 | D7 Library Policies | 5.0 Record Attendance | Closing time | system_settings library_closing_time |
| E8 | 6.0 Send Notifications | Patron | Notifications | notifications page; lib/notifications.ts |
| E13 | 6.0 Send Notifications | Email Service | Reminder email | lib/mail.ts sendDueSoonEmail, sendOverdueEmail |
| E24 | Librarian | 6.0 Send Notifications | Announcement | app/api/notifications/bulk (super_admin, librarian) |
| I25 | D1 User Accounts | 6.0 Send Notifications | Recipient email | profiles email in runMaintenanceTasks |
| I26 | D4 Borrowing Records | 6.0 Send Notifications | Due and overdue loans | runMaintenanceTasks borrowing_records query |
| I27 | 6.0 Send Notifications | D4 Borrowing Records | Overdue status and reminder flag | reminder_sent, overdue_notified, status OVERDUE |
| I28 | D7 Library Policies | 6.0 Send Notifications | Reminder days | system_settings due_soon_reminder_days |
| I29 | 6.0 Send Notifications | D6 Notifications | Notification | sendNotification, sendBulkNotifications, send_bulk_notifications_by_target |
| I30 | D6 Notifications | 6.0 Send Notifications | Notification list | notifications page reads |
| E25 | Librarian | 7.0 Administer Policies and Reports | Policy settings and report request | api/admin/policy-settings; actions/reports.ts |
| E26 | 7.0 Administer Policies and Reports | Librarian | Reports and audit logs | analytics, Report Builder; api/admin/audit-logs (+export) |
| E28 | Super Admin | 7.0 Administer Policies and Reports | Archive request | api/admin/archive POST (super_admin) |
| E29 | 7.0 Administer Policies and Reports | Super Admin | Archive summary | api/admin/archive GET/POST result |
| I31 | D1 User Accounts | 7.0 Administer Policies and Reports | User data | reports users dataset |
| I32 | D2 Catalog | 7.0 Administer Policies and Reports | Inventory data | reports inventory dataset |
| I33 | D4 Borrowing Records | 7.0 Administer Policies and Reports | Loan data | reports borrowing dataset; archive count |
| I34 | D5 Attendance | 7.0 Administer Policies and Reports | Attendance data | reports attendance dataset; archive count |
| I35 | D7 Library Policies | 7.0 Administer Policies and Reports | Current policies | policy-settings GET |
| I36 | 7.0 Administer Policies and Reports | D7 Library Policies | Updated policies | policy-settings PATCH |
| I37 | D8 Audit Trail | 7.0 Administer Policies and Reports | Audit logs | api/admin/audit-logs |
| I38 | 7.0 Administer Policies and Reports | D4 Borrowing Records | Archived loans | archive_old_logs() -> borrowing_records_archive |
| I39 | 7.0 Administer Policies and Reports | D5 Attendance | Archived attendance | archive_old_logs() -> attendance_archive |
| I40 | 7.0 Administer Policies and Reports | D8 Audit Trail | Audit entry | policy-settings, archive, reports audit |

## 3. Data stores

| Store | Tables | Written by | Read by |
| --- | --- | --- | --- |
| D1 User Accounts | profiles, library_cards, ui_preferences | 1.0 | 1.0, 4.0, 5.0, 6.0, 7.0 |
| D2 Catalog | books, book_copies, categories, book_copy_lifecycle, catalog_import_jobs, catalog_import_items | 2.0, 4.0 | 2.0, 3.0, 4.0, 7.0 |
| D3 Reservations | reservations | 3.0 | 3.0 |
| D4 Borrowing Records | borrowing_records, borrowing_records_archive, checkout_idempotency, return_idempotency | 4.0, 6.0, 7.0 | 4.0, 6.0, 7.0 |
| D5 Attendance | attendance, attendance_archive | 5.0, 7.0 | 5.0, 7.0 |
| D6 Notifications | notifications | 6.0 | 6.0 |
| D7 Library Policies | system_settings | 7.0 | 3.0, 4.0, 5.0, 6.0, 7.0 |
| D8 Audit Trail | audit_logs | 1.0, 2.0, 3.0, 4.0, 7.0 | 7.0 |

## 4. Process input and output summary

| Process | Inputs | Outputs |
| --- | --- | --- |
| 1.0 Manage User Accounts | 5 | 5 |
| 2.0 Maintain Catalog | 5 | 6 |
| 3.0 Process Reservations | 5 | 4 |
| 4.0 Process Circulation | 5 | 6 |
| 5.0 Record Attendance | 4 | 2 |
| 6.0 Send Notifications | 6 | 4 |
| 7.0 Administer Policies and Reports | 8 | 6 |

Not drawn: demo login and demo_accounts (temporary, development only). The daily scheduled job (Vercel Cron) is a time trigger, not an external entity; it starts reservation expiry in 3.0, overdue and due-soon reminders in 6.0, and auto time-out in 5.0.
