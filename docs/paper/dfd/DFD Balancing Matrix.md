# Lumina LMS DFD Balancing Matrix

Generated from the same model that draws the diagrams. Level 0 flows: 10. Level 1 flows: 73 (31 external, 42 internal). Every Level 0 flow has at least one Level 1 flow with the same entity and direction, and every Level 1 flow that touches an external entity maps to exactly one Level 0 flow.

| External entity | L0 ID | Level 0 data flow | Level 1 process | Level 1 data flow | Direction | Status | Implementation reference | Role limits |
|---|---|---|---|---|---|---|---|---|
| Patron | A1 | Sign-in and profile data, catalog searches, reservation requests, read and cleared notices | 1.0 Manage User Accounts and Access | Sign-in, profile data | Entity to system | Balanced | components/hero.tsx:30; lib/actions/onboarding.ts:32; lib/actions/profile.ts:10 |  |
| Patron | A1 | Sign-in and profile data, catalog searches, reservation requests, read and cleared notices | 2.0 Maintain Catalog and Inventory | Catalog searches | Entity to system | Balanced | student-catalog/page.tsx:72; books-core.ts:124 |  |
| Patron | A1 | Sign-in and profile data, catalog searches, reservation requests, read and cleared notices | 3.0 Process Reservations | Reservation requests | Entity to system | Balanced | ReserveTitleButton.tsx:89; api/circulation/reservations; reservations.ts:67 cancel |  |
| Patron | A1 | Sign-in and profile data, catalog searches, reservation requests, read and cleared notices | 7.0 Send Notifications and Reminders | Read, cleared notices | Entity to system | Balanced | hooks/use-notifications.ts:203-242 |  |
| Patron | A2 | Account status, library card, book availability, reservation status, loans and fines, attendance history, library FAQs, notifications | 1.0 Manage User Accounts and Access | Account status, card | System to entity | Balanced | lib/auth/permissions.ts:93; app/(auth)/callback/route.ts |  |
| Patron | A2 | Account status, library card, book availability, reservation status, loans and fines, attendance history, library FAQs, notifications | 2.0 Maintain Catalog and Inventory | Book availability | System to entity | Balanced | public-catalog.ts:30; reservations.ts:7 |  |
| Patron | A2 | Account status, library card, book availability, reservation status, loans and fines, attendance history, library FAQs, notifications | 3.0 Process Reservations | Reservation status | System to entity | Balanced | create_reservation_atomic (READY/ACTIVE, queue position) |  |
| Patron | A2 | Account status, library card, book availability, reservation status, loans and fines, attendance history, library FAQs, notifications | 4.0 Process Circulation and Fines | Loans and fines | System to entity | Balanced | history page; history.ts:277 personal export |  |
| Patron | A2 | Account status, library card, book availability, reservation status, loans and fines, attendance history, library FAQs, notifications | 5.0 Record Library Attendance | Attendance history | System to entity | Balanced | ProtectedNav.tsx:92; attendance.ts:354 own rows |  |
| Patron | A2 | Account status, library card, book availability, reservation status, loans and fines, attendance history, library FAQs, notifications | 6.0 Maintain Policies and Announcements | Library FAQs | System to entity | Balanced | student_faq_list on dashboard |  |
| Patron | A2 | Account status, library card, book availability, reservation status, loans and fines, attendance history, library FAQs, notifications | 7.0 Send Notifications and Reminders | Notifications | System to entity | Balanced | hooks/use-notifications.ts:37 |  |
| Library Personnel | B1 | Sign-in, account changes, book and copy data, circulation and attendance scans, fine settlements, policies, announcements, maintenance, report and archive requests, read notices | 1.0 Manage User Accounts and Access | Sign-in, account changes | Entity to system | Balanced | app/api/users/route.ts:20 PATCH; app/api/admin/annual-reset/route.ts | Librarian: approve, deactivate, edit profiles. Super Administrator only: roles, permissions, suspend/archive, annual reset. |
| Library Personnel | B1 | Sign-in, account changes, book and copy data, circulation and attendance scans, fine settlements, policies, announcements, maintenance, report and archive requests, read notices | 2.0 Maintain Catalog and Inventory | Book and copy data | Entity to system | Balanced | catalog/books.ts:40-146; copies.ts:60-201; api/admin/categories | Librarian and Super Administrator only; Library Staff (manage_inventory) view inventory and QR labels read-only. |
| Library Personnel | B1 | Sign-in, account changes, book and copy data, circulation and attendance scans, fine settlements, policies, announcements, maintenance, report and archive requests, read notices | 4.0 Process Circulation and Fines | Scans, fine settlements | Entity to system | Balanced | circulation.ts:263,418; history.ts:315; override circulation.ts:289 | Library Staff need manage_circulation; overrides of borrowing blocks are Librarian and Super Administrator only. |
| Library Personnel | B1 | Sign-in, account changes, book and copy data, circulation and attendance scans, fine settlements, policies, announcements, maintenance, report and archive requests, read notices | 5.0 Record Library Attendance | Attendance scans | Entity to system | Balanced | attendance.ts:94 recordAttendanceByCard | Library Staff need manage_attendance. |
| Library Personnel | B1 | Sign-in, account changes, book and copy data, circulation and attendance scans, fine settlements, policies, announcements, maintenance, report and archive requests, read notices | 6.0 Maintain Policies and Announcements | Policies, announcements | Entity to system | Balanced | api/admin/policy-settings POST; api/notifications/bulk | Librarian and Super Administrator only. |
| Library Personnel | B1 | Sign-in, account changes, book and copy data, circulation and attendance scans, fine settlements, policies, announcements, maintenance, report and archive requests, read notices | 7.0 Send Notifications and Reminders | Read notices, maintenance | Entity to system | Balanced | use-notifications.ts:203-242; api/notifications/maintenance; api/test-email | Maintenance run and test email are Super Administrator only. |
| Library Personnel | B1 | Sign-in, account changes, book and copy data, circulation and attendance scans, fine settlements, policies, announcements, maintenance, report and archive requests, read notices | 8.0 Generate Reports and Archive Records | Report, archive requests | Entity to system | Balanced | reports.ts:273; api/admin/audit-logs; api/admin/archive | Reports and audit logs: Librarian and Super Administrator. Archive: Super Administrator only. |
| Library Personnel | B2 | Access status, user records, inventory and QR labels, circulation and attendance results, current policies, notifications, reports, audit logs, archives | 1.0 Manage User Accounts and Access | Access status, user records | System to entity | Balanced | lib/actions/users.ts:25 getUsers |  |
| Library Personnel | B2 | Access status, user records, inventory and QR labels, circulation and attendance results, current policies, notifications, reports, audit logs, archives | 2.0 Maintain Catalog and Inventory | Inventory, QR labels | System to entity | Balanced | catalog/import-export.ts:55,119; inventory pages |  |
| Library Personnel | B2 | Access status, user records, inventory and QR labels, circulation and attendance results, current policies, notifications, reports, audit logs, archives | 4.0 Process Circulation and Fines | Circulation results | System to entity | Balanced | circulation.ts:124 resolveScan; history.ts:76,494 |  |
| Library Personnel | B2 | Access status, user records, inventory and QR labels, circulation and attendance results, current policies, notifications, reports, audit logs, archives | 5.0 Record Library Attendance | Attendance results | System to entity | Balanced | attendance.ts:354 getAttendanceHistory |  |
| Library Personnel | B2 | Access status, user records, inventory and QR labels, circulation and attendance results, current policies, notifications, reports, audit logs, archives | 6.0 Maintain Policies and Announcements | Current policies | System to entity | Balanced | app/(authenticated)/policies/page.tsx |  |
| Library Personnel | B2 | Access status, user records, inventory and QR labels, circulation and attendance results, current policies, notifications, reports, audit logs, archives | 7.0 Send Notifications and Reminders | Notifications | System to entity | Balanced | hooks/use-notifications.ts:37 |  |
| Library Personnel | B2 | Access status, user records, inventory and QR labels, circulation and attendance results, current policies, notifications, reports, audit logs, archives | 8.0 Generate Reports and Archive Records | Reports, audit logs, archives | System to entity | Balanced | analytics.ts:35; report-workbook.ts; audit-logs/export; archive GET |  |
| Microsoft 365 | F1 | Authentication request | 1.0 Manage User Accounts and Access | Authentication request | System to entity | Balanced | components/hero.tsx:30 provider azure |  |
| Microsoft 365 | F2 | Verified identity | 1.0 Manage User Accounts and Access | Verified identity | Entity to system | Balanced | app/(auth)/callback/route.ts exchangeCodeForSession; handle_new_user |  |
| Book Metadata Services | G1 | ISBN lookup request | 2.0 Maintain Catalog and Inventory | ISBN lookup request | System to entity | Balanced | lib/isbn-lookup.ts:62-106 |  |
| Book Metadata Services | G2 | Book metadata and cover | 2.0 Maintain Catalog and Inventory | Book metadata, cover | Entity to system | Balanced | lib/isbn-lookup.ts:78; catalog-import-worker.ts |  |
| Email (SMTP) Service | H1 | Reminder and test emails | 7.0 Send Notifications and Reminders | Reminder and test emails | System to entity | Balanced | lib/mail.ts:138,187,235 |  |
| Email (SMTP) Service | H2 | Email send status | 7.0 Send Notifications and Reminders | Email send status | Entity to system | Balanced | notifications.ts:100-110,197-205 |  |

## Store reads not drawn

D6 Library Policies is read by several processes. These lines are left off the figure to keep it readable and are stated in its note:

- D6 Library Policies to 1.0 Manage User Accounts and Access: Academic programs
- D6 Library Policies to 3.0 Process Reservations: Reservation rules
- D6 Library Policies to 4.0 Process Circulation and Fines: Loan rules, fine rate
- D6 Library Policies to 5.0 Record Library Attendance: Library closing time
- D6 Library Policies to 7.0 Send Notifications and Reminders: Reminder days
- D6 Library Policies to 8.0 Generate Reports and Archive Records: Fine rate

## Detailed flow catalogue

The figure groups Library Staff, Librarian and Super Administrator as Library Personnel. The per-role version (109 Level 1 flows) is kept below and in the workbook sheet *Detailed flow catalogue*.

| Source | Destination | Data flow | Reference |
|---|---|---|---|
| Patron | Manage User Accounts and Access | Sign-in request, onboarding profile, photo | components/hero.tsx:30 (signInWithOAuth azure); lib/actions/onboarding.ts:32 submitOnboarding |
| Manage User Accounts and Access | Patron | Access status, library card | lib/auth/permissions.ts:93 isAccessBlocked; app/(auth)/callback/route.ts ensureStaticLibraryCardAssets |
| Library Staff | Manage User Accounts and Access | Sign-in request, profile photo | components/hero.tsx:30; lib/actions/profile.ts:10,65 |
| Manage User Accounts and Access | Library Staff | Access status, library card | lib/auth/permissions.ts:93; components/dashboard/DashboardClient.tsx (My Library Card) |
| Librarian | Manage User Accounts and Access | Sign-in request, photo, account approvals | app/api/users/route.ts:20 PATCH (status ACTIVE/PENDING/INACTIVE, profile fields) |
| Manage User Accounts and Access | Librarian | Access status, user records | lib/actions/users.ts:25 getUsers (librarians cannot see super admins) |
| Super Administrator | Manage User Accounts and Access | Sign-in request, photo, roles, permissions, status, annual reset | app/api/users/route.ts:105-180 (role, permissions SA only); app/api/admin/annual-reset/route.ts |
| Manage User Accounts and Access | Super Administrator | Access status, user records | lib/actions/users.ts:25 getUsers |
| Manage User Accounts and Access | Microsoft 365 | Authentication request | components/hero.tsx:30 provider azure |
| Microsoft 365 | Manage User Accounts and Access | Verified Microsoft identity | app/(auth)/callback/route.ts exchangeCodeForSession; handle_new_user (schema_clean_install.sql) reads name, email, avatar_url |
| User Accounts | Manage User Accounts and Access | Account records | lib/auth-helpers.ts:59 getMe; lib/actions/users.ts:47 |
| Manage User Accounts and Access | User Accounts | Account and card updates | handle_new_user trigger (PENDING profile + library card, @alabang.sti.edu.ph only); app/api/users/route.ts:115-140; lib/actions/profile.ts |
| Library Policies | Manage User Accounts and Access | Academic programs | lib/actions/onboarding.ts:8 getAcademicPrograms (system_settings) |
| Manage User Accounts and Access | Audit Trail | Account audit entries | lib/actions/onboarding.ts:77; lib/actions/profile.ts:51,79; app/api/users/route.ts:119,239 logAuditActivity; app/api/admin/annual-reset/route.ts:24 logAuditActivity |
| Patron | Maintain Catalog and Inventory | Catalog searches | app/(authenticated)/student-catalog/page.tsx:72; lib/actions/books-core.ts:124 search_book_ids |
| Maintain Catalog and Inventory | Patron | Book details, availability | lib/actions/public-catalog.ts:30; lib/actions/reservations.ts:7 getBookAvailabilityStatus |
| Maintain Catalog and Inventory | Library Staff | Inventory records, QR labels | lib/actions/catalog/books.ts:25 assertStaffCatalogAccess(true); manage_inventory (read-only) |
| Librarian | Maintain Catalog and Inventory | Book, copy, category data | lib/actions/catalog/books.ts:40,107,146; copies.ts:60-201; app/api/admin/categories; import-export.ts:162 |
| Maintain Catalog and Inventory | Librarian | Inventory, exports, QR labels | lib/actions/catalog/import-export.ts:55,119; app/(authenticated)/inventory |
| Super Administrator | Maintain Catalog and Inventory | Book, copy, category data | same as Librarian; category delete SA only (app/api/admin/categories/[id]/route.ts:173) |
| Maintain Catalog and Inventory | Super Administrator | Inventory, exports, QR labels | lib/actions/catalog/import-export.ts:55,119 |
| Maintain Catalog and Inventory | Book Metadata Services | ISBN lookup request | lib/isbn-lookup.ts:62-106 (Google Books, Open Library) |
| Book Metadata Services | Maintain Catalog and Inventory | Book metadata, cover | lib/isbn-lookup.ts:78 covers.openlibrary.org; lib/catalog-import-worker.ts |
| Catalog and Inventory | Maintain Catalog and Inventory | Book and copy records | lib/actions/catalog/copies.ts:242 getBookAdminDetails |
| Maintain Catalog and Inventory | Catalog and Inventory | Book and copy updates | create_book_with_acquisition, create_book_copy_batch, change_book_copy_lifecycle, apply_catalog_spreadsheet RPCs |
| Maintain Catalog and Inventory | Audit Trail | Catalog audit entries | createSafeAction auditAction (lib/actions/action-utils.ts:116) |
| Reservations | Maintain Catalog and Inventory | Reservation queue | getBookAdminDetails (copies.ts:242+); change_book_copy_lifecycle blocks on ACTIVE/READY reservations |
| Maintain Catalog and Inventory | Reservations | Promoted reservations | recover_book_copy -> release_copy (copies.ts:166) |
| Loans and Fines | Maintain Catalog and Inventory | Open loans | change_book_copy_lifecycle checks borrowing_records for the copy |
| Maintain Catalog and Inventory | Loans and Fines | Lost loan status | change_book_copy_lifecycle sets the open loan to LOST |
| Maintain Catalog and Inventory | Notifications | Reservation notices | release_copy inserts 'Reservation Ready for Pickup' |
| Patron | Process Reservations | Reservations, cancellations | components/common/ReserveTitleButton.tsx:89; app/api/circulation/reservations/route.ts; lib/actions/reservations.ts:67 |
| Process Reservations | Patron | Reservation status | create_reservation_atomic returns status READY/ACTIVE + queue_position; lib/actions/reservations.ts:118 |
| Catalog and Inventory | Process Reservations | Copy availability | create_reservation_atomic (NO_CIRCULATING_COPIES, BOOK_ARCHIVED) |
| Process Reservations | Catalog and Inventory | Copy hold status | create_reservation_atomic sets copy RESERVED; release_copy on cancel |
| Loans and Fines | Process Reservations | Overdue loans, unpaid fines | create_reservation_atomic BORROWING_BLOCKED check |
| Reservations | Process Reservations | Reservation queue, expiries | create_reservation_atomic DUPLICATE / RESERVATION_LIMIT checks |
| Process Reservations | Reservations | Reservation records | expiry: lib/notifications.ts:233-245 (READY past hold_expires_at -> EXPIRED, release_copy); create_reservation_atomic insert; cancelReservation; compress_reservation_queue |
| Library Policies | Process Reservations | Reservation rules | system_settings reservation limit and hold expiry days |
| Process Reservations | Notifications | Reservation notices | expiry notice lib/notifications.ts:248; release_copy inserts 'Reservation Ready for Pickup' notification (schema_clean_install.sql ~941) |
| Process Reservations | Audit Trail | Reservation audit entries | app/api/circulation/reservations/route.ts:83 (create); lib/actions/reservations.ts:113 auditAction cancel |
| Library Staff | Process Circulation and Fines | Scans, fine settlements | lib/actions/circulation.ts:263 checkoutBook, :418 returnBook; lib/actions/history.ts:315 settleBorrowingFine (manage_circulation) |
| Process Circulation and Fines | Library Staff | Circulation results, logs | lib/actions/circulation.ts:124 resolveScan; lib/actions/history.ts:76 getBorrowingHistory |
| Librarian | Process Circulation and Fines | Scans, settlements, overrides | lib/actions/circulation.ts:289 override (librarian and super admin only) |
| Process Circulation and Fines | Librarian | Circulation results, logs | lib/actions/history.ts:494 getUserBorrowingHistory |
| Super Administrator | Process Circulation and Fines | Scans, settlements, overrides | lib/actions/circulation.ts:289 |
| Process Circulation and Fines | Super Administrator | Circulation results, logs | lib/actions/history.ts:76,494 |
| Process Circulation and Fines | Patron | Borrowing history, fines | app/(authenticated)/history (My Borrowing); lib/actions/history.ts:277 exportBorrowingHistory scope personal |
| User Accounts | Process Circulation and Fines | Card and account status | lib/actions/circulation.ts:146-166 (card ACTIVE, account status) |
| Catalog and Inventory | Process Circulation and Fines | Copy status | lib/actions/circulation.ts:104,220 |
| Process Circulation and Fines | Catalog and Inventory | Updated copy status | process_qr_checkout / process_qr_return RPCs |
| Loans and Fines | Process Circulation and Fines | Loan and fine records | lib/actions/circulation.ts:46; lib/fines.ts |
| Process Circulation and Fines | Loans and Fines | Loans, returns, settled fines | process_qr_checkout, process_qr_return; settleBorrowingFine (PAID/CONDONED) |
| Reservations | Process Circulation and Fines | Ready reservations | process_qr_checkout fulfils the borrower's READY hold |
| Process Circulation and Fines | Reservations | Reservation updates | process_qr_return -> release_copy promotes next in queue |
| Library Policies | Process Circulation and Fines | Loan rules, fine rate | lib/actions/circulation.ts:51 system_settings; overdue_fine_per_day |
| Process Circulation and Fines | Notifications | Borrow, return notices | lib/actions/circulation.ts:388,566 sendNotification |
| Process Circulation and Fines | Audit Trail | Circulation audit entries | lib/actions/circulation.ts:350,366,538 logAuditActivity |
| Library Staff | Record Library Attendance | Attendance card scans | lib/actions/attendance.ts:94 recordAttendanceByCard (manage_attendance) |
| Record Library Attendance | Library Staff | Attendance results, logs | lib/actions/attendance.ts:354 getAttendanceHistory |
| Librarian | Record Library Attendance | Attendance card scans | lib/actions/attendance.ts:94 |
| Record Library Attendance | Librarian | Attendance results, logs | lib/actions/attendance.ts:354 |
| Super Administrator | Record Library Attendance | Attendance card scans | lib/actions/attendance.ts:94 |
| Record Library Attendance | Super Administrator | Attendance results, logs | lib/actions/attendance.ts:354 |
| Record Library Attendance | Patron | Attendance history | components/layout/ProtectedNav.tsx:92 (minRole patron); getAttendanceHistory own rows |
| User Accounts | Record Library Attendance | Library card status | lib/actions/attendance.ts:105-122 |
| Attendance Records | Record Library Attendance | Open attendance sessions | lib/actions/attendance.ts:154-226 |
| Record Library Attendance | Attendance Records | Time-in, time-out records | lib/actions/attendance.ts:180-308 (60 s re-scan, No Log Out); auto_checkout_forgotten_attendance (lib/notifications.ts:264) |
| Library Policies | Record Library Attendance | Library closing time | lib/actions/attendance.ts:59 library_closing_time |
| Record Library Attendance | Notifications | Attendance notices | lib/actions/attendance.ts:239,285,314 sendNotification |
| Librarian | Maintain Policies and Announcements | Policies, FAQs, announcements | app/api/admin/policy-settings/route.ts:22 POST; app/api/notifications/bulk/route.ts |
| Maintain Policies and Announcements | Librarian | Current policies | app/(authenticated)/policies/page.tsx |
| Super Administrator | Maintain Policies and Announcements | Policies, FAQs, announcements | app/api/admin/policy-settings/route.ts:22 |
| Maintain Policies and Announcements | Super Administrator | Current policies | app/(authenticated)/policies/page.tsx |
| Maintain Policies and Announcements | Patron | Library FAQs | student_faq_list setting shown on the dashboard (lib/actions/policy-constants.ts:108) |
| Library Policies | Maintain Policies and Announcements | Policy values | app/api/admin/policy-settings/route.ts:9 |
| Maintain Policies and Announcements | Library Policies | Policy updates | app/api/admin/policy-settings/route.ts:58-80 |
| User Accounts | Maintain Policies and Announcements | Announcement recipients | send_bulk_notifications_by_target selects profiles by audience |
| Maintain Policies and Announcements | Notifications | Announcements | send_bulk_notifications_by_target inserts notifications |
| Maintain Policies and Announcements | Audit Trail | Policy audit entries | app/api/admin/policy-settings/route.ts:137 logAuditActivity |
| Super Administrator | Send Notifications and Reminders | Maintenance run, test email, read notices | app/api/notifications/maintenance/route.ts; app/api/test-email/route.ts (super_admin only) |
| Patron | Send Notifications and Reminders | Read and cleared notices | hooks/use-notifications.ts:203,224 is_read; :242 delete |
| Send Notifications and Reminders | Patron | Notifications | hooks/use-notifications.ts:37; app/(authenticated)/notifications |
| Library Staff | Send Notifications and Reminders | Read and cleared notices | hooks/use-notifications.ts:203-242 |
| Send Notifications and Reminders | Library Staff | Notifications | hooks/use-notifications.ts:37; app/(authenticated)/notifications |
| Librarian | Send Notifications and Reminders | Read and cleared notices | hooks/use-notifications.ts:203-242 |
| Send Notifications and Reminders | Librarian | Notifications | hooks/use-notifications.ts:37; app/(authenticated)/notifications |
| Send Notifications and Reminders | Super Administrator | Notifications, maintenance results | app/(authenticated)/notifications; runMaintenanceTasks results |
| Send Notifications and Reminders | Email (SMTP) Service | Due-soon, overdue, test emails | lib/mail.ts:138,187,235 transporter.sendMail |
| Email (SMTP) Service | Send Notifications and Reminders | Email send status | lib/notifications.ts:100-110,197-205 (failed send is retried) |
| Notifications | Send Notifications and Reminders | Notification records | hooks/use-notifications.ts:37-70 |
| Send Notifications and Reminders | Notifications | Due-soon, overdue notices, read flags | hooks/use-notifications.ts:203-242 (read, clear); lib/notifications.ts:83,173,248 sendNotification |
| Loans and Fines | Send Notifications and Reminders | Due and overdue loans | lib/notifications.ts:61,128 |
| Send Notifications and Reminders | Loans and Fines | Reminder flags, overdue status | lib/notifications.ts:113 reminder_sent; :153 status OVERDUE |
| User Accounts | Send Notifications and Reminders | Borrower names, emails | lib/notifications.ts:61 profiles(full_name, email) |
| Library Policies | Send Notifications and Reminders | Reminder days | lib/notifications.ts:48 due_soon_reminder_days |
| Librarian | Generate Reports and Archive Records | Report, audit log requests | lib/actions/reports.ts:273 requestReport; app/api/admin/audit-logs (filters, export) |
| Generate Reports and Archive Records | Librarian | Analytics, reports, audit logs | lib/actions/analytics.ts:35; lib/report-workbook.ts; app/api/admin/audit-logs/export/route.ts |
| Super Administrator | Generate Reports and Archive Records | Report, audit, archive requests | lib/actions/reports.ts:273; app/api/admin/archive/route.ts:235 (super_admin) |
| Generate Reports and Archive Records | Super Administrator | Analytics, reports, audit logs, archive file | app/api/admin/archive/route.ts:169 GET (Excel export) |
| User Accounts | Generate Reports and Archive Records | User records | lib/actions/reports.ts:90 users dataset |
| Catalog and Inventory | Generate Reports and Archive Records | Inventory records | get_analytics_summary; reports inventory dataset |
| Loans and Fines | Generate Reports and Archive Records | Loan records | get_analytics_summary; reports borrowing dataset |
| Attendance Records | Generate Reports and Archive Records | Attendance records | get_analytics_summary; reports attendance dataset |
| Library Policies | Generate Reports and Archive Records | Fine rate | lib/actions/reports.ts:241 overdue_fine_per_day |
| Audit Trail | Generate Reports and Archive Records | Audit log entries | app/api/admin/audit-logs/route.ts (librarians do not see super admin actions) |
| Generate Reports and Archive Records | Loans and Fines | Archived loans | archive_old_logs RPC (app/api/admin/archive/route.ts:249) |
| Generate Reports and Archive Records | Attendance Records | Archived attendance | archive_old_logs RPC |
| Generate Reports and Archive Records | Audit Trail | Report, archive audit entries | lib/actions/reports.ts:266 report_generated; app/api/admin/archive/route.ts:271 logAuditActivity |
