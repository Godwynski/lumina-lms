# Lumina LMS DFD Implementation References

Source of truth: the application code and the live Supabase schema (19 public tables, checked read-only on 2026-11-29). Paths are relative to the repository root.

## Data stores

| Store | Name | Database objects |
|---|---|---|
| D1 | User Accounts | profiles, library_cards, profile photos and card QR images (Supabase Storage) |
| D2 | Catalog and Inventory | categories, books, book_copies, book_copy_lifecycle, catalog_import_jobs/items, book-covers bucket |
| D3 | Reservations | reservations |
| D4 | Loans and Fines | borrowing_records, borrowing_records_archive |
| D5 | Attendance Records | attendance, attendance_archive |
| D6 | Library Policies | system_settings (loan, fine, reservation, attendance, reminder rules, academic programs, FAQs) |
| D7 | Notifications | notifications |
| D8 | Audit Trail | audit_logs |

Tables deliberately not drawn as data stores:

- `checkout_idempotency, return_idempotency`: Technical duplicate-scan guards; no business data.
- `ui_preferences`: Per-user screen settings (sidebar, table layout); not library data.
- `demo_accounts`: Temporary evaluation login; excluded by decision (paper is Microsoft 365 only).

## 1.0 Manage User Accounts and Access

| From | To | Data flow | Reference |
|---|---|---|---|
| Patron | Manage User Accounts and Access | Sign-in, profile data | components/hero.tsx:30; lib/actions/onboarding.ts:32; lib/actions/profile.ts:10 |
| Manage User Accounts and Access | Patron | Account status, card | lib/auth/permissions.ts:93; app/(auth)/callback/route.ts |
| Library Personnel | Manage User Accounts and Access | Sign-in, account changes | app/api/users/route.ts:20 PATCH; app/api/admin/annual-reset/route.ts |
| Manage User Accounts and Access | Library Personnel | Access status, user records | lib/actions/users.ts:25 getUsers |
| Manage User Accounts and Access | Microsoft 365 | Authentication request | components/hero.tsx:30 provider azure |
| Microsoft 365 | Manage User Accounts and Access | Verified identity | app/(auth)/callback/route.ts exchangeCodeForSession; handle_new_user |
| User Accounts | Manage User Accounts and Access | Account records | lib/auth-helpers.ts:59 getMe |
| Manage User Accounts and Access | User Accounts | Account updates | handle_new_user (PENDING profile + card); app/api/users/route.ts:115-140 |
| Manage User Accounts and Access | Audit Trail | Audit entries | app/api/users/route.ts:119,239; onboarding.ts:77; profile.ts:51 |

## 2.0 Maintain Catalog and Inventory

| From | To | Data flow | Reference |
|---|---|---|---|
| Patron | Maintain Catalog and Inventory | Catalog searches | student-catalog/page.tsx:72; books-core.ts:124 |
| Maintain Catalog and Inventory | Patron | Book availability | public-catalog.ts:30; reservations.ts:7 |
| Library Personnel | Maintain Catalog and Inventory | Book and copy data | catalog/books.ts:40-146; copies.ts:60-201; api/admin/categories |
| Maintain Catalog and Inventory | Library Personnel | Inventory, QR labels | catalog/import-export.ts:55,119; inventory pages |
| Maintain Catalog and Inventory | Book Metadata Services | ISBN lookup request | lib/isbn-lookup.ts:62-106 |
| Book Metadata Services | Maintain Catalog and Inventory | Book metadata, cover | lib/isbn-lookup.ts:78; catalog-import-worker.ts |
| Catalog and Inventory | Maintain Catalog and Inventory | Catalog records | copies.ts:242 getBookAdminDetails |
| Maintain Catalog and Inventory | Catalog and Inventory | Catalog updates | create_book_with_acquisition, create_book_copy_batch, change_book_copy_lifecycle |
| Maintain Catalog and Inventory | Audit Trail | Audit entries | action-utils.ts:116 auditAction |

## 3.0 Process Reservations

| From | To | Data flow | Reference |
|---|---|---|---|
| Patron | Process Reservations | Reservation requests | ReserveTitleButton.tsx:89; api/circulation/reservations; reservations.ts:67 cancel |
| Process Reservations | Patron | Reservation status | create_reservation_atomic (READY/ACTIVE, queue position) |
| Catalog and Inventory | Process Reservations | Copy availability | create_reservation_atomic |
| Process Reservations | Catalog and Inventory | Copy hold status | create_reservation_atomic; release_copy |
| Reservations | Process Reservations | Reservation queue | create_reservation_atomic; notifications.ts:233 expiry |
| Process Reservations | Reservations | Reservation updates | insert, cancel, expire (notifications.ts:240) |
| Loans and Fines | Process Reservations | Borrowing blocks | create_reservation_atomic BORROWING_BLOCKED |
| Process Reservations | Notifications | Reservation notices | release_copy 'Ready for Pickup'; notifications.ts:248 expired |
| Process Reservations | Audit Trail | Audit entries | api/circulation/reservations/route.ts:83; reservations.ts:113 |

## 4.0 Process Circulation and Fines

| From | To | Data flow | Reference |
|---|---|---|---|
| Library Personnel | Process Circulation and Fines | Scans, fine settlements | circulation.ts:263,418; history.ts:315; override circulation.ts:289 |
| Process Circulation and Fines | Library Personnel | Circulation results | circulation.ts:124 resolveScan; history.ts:76,494 |
| Process Circulation and Fines | Patron | Loans and fines | history page; history.ts:277 personal export |
| User Accounts | Process Circulation and Fines | Card status | circulation.ts:146-166 |
| Catalog and Inventory | Process Circulation and Fines | Copy status | circulation.ts:104,220 |
| Process Circulation and Fines | Catalog and Inventory | Copy status updates | process_qr_checkout / process_qr_return |
| Process Circulation and Fines | Reservations | Fulfilled reservations | process_qr_checkout fulfils READY hold; return -> release_copy promotes next |
| Loans and Fines | Process Circulation and Fines | Loan records | circulation.ts:46; lib/fines.ts |
| Process Circulation and Fines | Loans and Fines | Loan, fine updates | process_qr_checkout/return; settleBorrowingFine |
| Process Circulation and Fines | Notifications | Circulation notices | circulation.ts:388,566 |
| Process Circulation and Fines | Audit Trail | Audit entries | circulation.ts:350,366,538 |

## 5.0 Record Library Attendance

| From | To | Data flow | Reference |
|---|---|---|---|
| Library Personnel | Record Library Attendance | Attendance scans | attendance.ts:94 recordAttendanceByCard |
| Record Library Attendance | Library Personnel | Attendance results | attendance.ts:354 getAttendanceHistory |
| Record Library Attendance | Patron | Attendance history | ProtectedNav.tsx:92; attendance.ts:354 own rows |
| User Accounts | Record Library Attendance | Card status | attendance.ts:105-122 |
| Attendance Records | Record Library Attendance | Open sessions | attendance.ts:154-226 |
| Record Library Attendance | Attendance Records | Attendance updates | attendance.ts:180-308; auto_checkout_forgotten_attendance |
| Record Library Attendance | Notifications | Attendance notices | attendance.ts:239,285,314 |

## 6.0 Maintain Policies and Announcements

| From | To | Data flow | Reference |
|---|---|---|---|
| Library Personnel | Maintain Policies and Announcements | Policies, announcements | api/admin/policy-settings POST; api/notifications/bulk |
| Maintain Policies and Announcements | Library Personnel | Current policies | app/(authenticated)/policies/page.tsx |
| Maintain Policies and Announcements | Patron | Library FAQs | student_faq_list on dashboard |
| Library Policies | Maintain Policies and Announcements | Policy values | policy-settings/route.ts:9 |
| Maintain Policies and Announcements | Library Policies | Policy updates | policy-settings/route.ts:58-80 |
| Maintain Policies and Announcements | Notifications | Announcements | send_bulk_notifications_by_target |
| Maintain Policies and Announcements | Audit Trail | Audit entries | policy-settings/route.ts:137 |

## 7.0 Send Notifications and Reminders

| From | To | Data flow | Reference |
|---|---|---|---|
| Patron | Send Notifications and Reminders | Read, cleared notices | hooks/use-notifications.ts:203-242 |
| Send Notifications and Reminders | Patron | Notifications | hooks/use-notifications.ts:37 |
| Library Personnel | Send Notifications and Reminders | Read notices, maintenance | use-notifications.ts:203-242; api/notifications/maintenance; api/test-email |
| Send Notifications and Reminders | Library Personnel | Notifications | hooks/use-notifications.ts:37 |
| Send Notifications and Reminders | Email (SMTP) Service | Reminder and test emails | lib/mail.ts:138,187,235 |
| Email (SMTP) Service | Send Notifications and Reminders | Email send status | notifications.ts:100-110,197-205 |
| Notifications | Send Notifications and Reminders | Notification records | use-notifications.ts:37-70 |
| Send Notifications and Reminders | Notifications | Notices, read flags | notifications.ts:83,173; use-notifications.ts:203-242 |
| Loans and Fines | Send Notifications and Reminders | Due and overdue loans | notifications.ts:61,128 |
| Send Notifications and Reminders | Loans and Fines | Reminder, overdue flags | notifications.ts:113,153 |
| User Accounts | Send Notifications and Reminders | Borrower emails | notifications.ts:61 |

## 8.0 Generate Reports and Archive Records

| From | To | Data flow | Reference |
|---|---|---|---|
| Library Personnel | Generate Reports and Archive Records | Report, archive requests | reports.ts:273; api/admin/audit-logs; api/admin/archive |
| Generate Reports and Archive Records | Library Personnel | Reports, audit logs, archives | analytics.ts:35; report-workbook.ts; audit-logs/export; archive GET |
| User Accounts | Generate Reports and Archive Records | User records | reports.ts:90 |
| Catalog and Inventory | Generate Reports and Archive Records | Inventory records | get_analytics_summary; reports |
| Loans and Fines | Generate Reports and Archive Records | Loan records | get_analytics_summary; reports |
| Attendance Records | Generate Reports and Archive Records | Attendance records | get_analytics_summary; reports |
| Audit Trail | Generate Reports and Archive Records | Audit log entries | api/admin/audit-logs/route.ts |
| Generate Reports and Archive Records | Loans and Fines | Archived loans | archive_old_logs |
| Generate Reports and Archive Records | Attendance Records | Archived attendance | archive_old_logs |
| Generate Reports and Archive Records | Audit Trail | Audit entries | reports.ts:266; archive/route.ts:271 |
