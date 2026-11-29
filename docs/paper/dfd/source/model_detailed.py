"""Single source of truth for the Lumina LMS Level 0 and Level 1 DFDs.

Every flow carries the code reference that proves it. The renderer, the
balancing matrix and the validation checks are all generated from this file.
"""

ENTITIES = {
    "PAT": "Patron",
    "STF": "Library Staff",
    "LIB": "Librarian",
    "SA": "Super Administrator",
    "MS": "Microsoft 365",
    "META": "Book Metadata Services",
    "SMTP": "Email (SMTP) Service",
}

STORES = {
    "D1": "User Accounts",
    "D2": "Catalog and Inventory",
    "D3": "Reservations",
    "D4": "Loans and Fines",
    "D5": "Attendance Records",
    "D6": "Library Policies",
    "D7": "Notifications",
    "D8": "Audit Trail",
}

# Which database objects each logical store stands for (tables are not stores one-to-one).
STORE_TABLES = {
    "D1": "profiles, library_cards, profile photos and card QR images (Supabase Storage)",
    "D2": "categories, books, book_copies, book_copy_lifecycle, catalog_import_jobs/items, book-covers bucket",
    "D3": "reservations",
    "D4": "borrowing_records, borrowing_records_archive",
    "D5": "attendance, attendance_archive",
    "D6": "system_settings (loan, fine, reservation, attendance, reminder rules, academic programs, FAQs)",
    "D7": "notifications",
    "D8": "audit_logs",
}

EXCLUDED_TABLES = {
    "checkout_idempotency, return_idempotency": "Technical duplicate-scan guards; no business data.",
    "ui_preferences": "Per-user screen settings (sidebar, table layout); not library data.",
    "demo_accounts": "Temporary evaluation login; excluded by decision (paper is Microsoft 365 only).",
}

PROCESSES = {
    "1.0": "Manage User Accounts and Access",
    "2.0": "Maintain Catalog and Inventory",
    "3.0": "Process Reservations",
    "4.0": "Process Circulation and Fines",
    "5.0": "Record Library Attendance",
    "6.0": "Maintain Policies and Announcements",
    "7.0": "Send Notifications and Reminders",
    "8.0": "Generate Reports and Archive Records",
}

# Level 0 flows: (id, entity, direction, label). direction "in" = into the system.
L0 = [
    ("A1", "PAT", "in", "Sign-in request, onboarding profile and photo, catalog searches, reservation requests and cancellations, read and cleared notices"),
    ("A2", "PAT", "out", "Access status, library card, book details and availability, reservation status, borrowing history and fines, attendance history, FAQs, notifications"),
    ("B1", "STF", "in", "Sign-in request, profile photo, loan and return scans, fine settlements, attendance scans, read and cleared notices"),
    ("B2", "STF", "out", "Access status, library card, inventory records, QR labels, circulation and attendance results and logs, notifications"),
    ("C1", "LIB", "in", "Sign-in request, profile photo, account approvals, book, copy and category data, circulation and attendance scans, fine settlements, overrides, policies, FAQs, announcements, report and audit log requests, read and cleared notices"),
    ("C2", "LIB", "out", "Access status, user records, inventory records, exports, QR labels, circulation and attendance results and logs, current policies, notifications, analytics, reports, audit logs"),
    ("E1", "SA", "in", "Sign-in request, profile photo, roles, permissions, account status, annual reset, book, copy and category data, circulation and attendance scans, fine settlements, overrides, policies, FAQs, announcements, maintenance run, test email, report, audit log and archive requests, read and cleared notices"),
    ("E2", "SA", "out", "Access status, user records, inventory records, exports, QR labels, circulation and attendance results and logs, current policies, notifications, maintenance results, analytics, reports, audit logs, archive file"),
    ("F1", "MS", "out", "Authentication request"),
    ("F2", "MS", "in", "Verified Microsoft identity"),
    ("G1", "META", "out", "ISBN lookup request"),
    ("G2", "META", "in", "Book metadata and cover"),
    ("H1", "SMTP", "out", "Due-soon, overdue and test emails"),
    ("H2", "SMTP", "in", "Email send status"),
]

# Level 1 flows: (src, dst, label, level-0 flow id or None, code reference)
F = []


def f(src, dst, label, l0=None, ref=""):
    F.append(dict(src=src, dst=dst, label=label, l0=l0, ref=ref))


# ---------------- 1.0 Manage User Accounts and Access ----------------
P = "1.0"
f("PAT", P, "Sign-in request, onboarding profile, photo", "A1", "components/hero.tsx:30 (signInWithOAuth azure); lib/actions/onboarding.ts:32 submitOnboarding")
f(P, "PAT", "Access status, library card", "A2", "lib/auth/permissions.ts:93 isAccessBlocked; app/(auth)/callback/route.ts ensureStaticLibraryCardAssets")
f("STF", P, "Sign-in request, profile photo", "B1", "components/hero.tsx:30; lib/actions/profile.ts:10,65")
f(P, "STF", "Access status, library card", "B2", "lib/auth/permissions.ts:93; components/dashboard/DashboardClient.tsx (My Library Card)")
f("LIB", P, "Sign-in request, photo, account approvals", "C1", "app/api/users/route.ts:20 PATCH (status ACTIVE/PENDING/INACTIVE, profile fields)")
f(P, "LIB", "Access status, user records", "C2", "lib/actions/users.ts:25 getUsers (librarians cannot see super admins)")
f("SA", P, "Sign-in request, photo, roles, permissions, status, annual reset", "E1", "app/api/users/route.ts:105-180 (role, permissions SA only); app/api/admin/annual-reset/route.ts")
f(P, "SA", "Access status, user records", "E2", "lib/actions/users.ts:25 getUsers")
f(P, "MS", "Authentication request", "F1", "components/hero.tsx:30 provider azure")
f("MS", P, "Verified Microsoft identity", "F2", "app/(auth)/callback/route.ts exchangeCodeForSession; handle_new_user (schema_clean_install.sql) reads name, email, avatar_url")
f("D1", P, "Account records", None, "lib/auth-helpers.ts:59 getMe; lib/actions/users.ts:47")
f(P, "D1", "Account and card updates", None, "handle_new_user trigger (PENDING profile + library card, @alabang.sti.edu.ph only); app/api/users/route.ts:115-140; lib/actions/profile.ts")
f("D6", P, "Academic programs", None, "lib/actions/onboarding.ts:8 getAcademicPrograms (system_settings)")
f(P, "D8", "Account audit entries", None, "lib/actions/onboarding.ts:77; lib/actions/profile.ts:51,79; app/api/users/route.ts:119,239 logAuditActivity; app/api/admin/annual-reset/route.ts:24 logAuditActivity")

# ---------------- 2.0 Maintain Catalog and Inventory ----------------
P = "2.0"
f("PAT", P, "Catalog searches", "A1", "app/(authenticated)/student-catalog/page.tsx:72; lib/actions/books-core.ts:124 search_book_ids")
f(P, "PAT", "Book details, availability", "A2", "lib/actions/public-catalog.ts:30; lib/actions/reservations.ts:7 getBookAvailabilityStatus")
f(P, "STF", "Inventory records, QR labels", "B2", "lib/actions/catalog/books.ts:25 assertStaffCatalogAccess(true); manage_inventory (read-only)")
f("LIB", P, "Book, copy, category data", "C1", "lib/actions/catalog/books.ts:40,107,146; copies.ts:60-201; app/api/admin/categories; import-export.ts:162")
f(P, "LIB", "Inventory, exports, QR labels", "C2", "lib/actions/catalog/import-export.ts:55,119; app/(authenticated)/inventory")
f("SA", P, "Book, copy, category data", "E1", "same as Librarian; category delete SA only (app/api/admin/categories/[id]/route.ts:173)")
f(P, "SA", "Inventory, exports, QR labels", "E2", "lib/actions/catalog/import-export.ts:55,119")
f(P, "META", "ISBN lookup request", "G1", "lib/isbn-lookup.ts:62-106 (Google Books, Open Library)")
f("META", P, "Book metadata, cover", "G2", "lib/isbn-lookup.ts:78 covers.openlibrary.org; lib/catalog-import-worker.ts")
f("D2", P, "Book and copy records", None, "lib/actions/catalog/copies.ts:242 getBookAdminDetails")
f(P, "D2", "Book and copy updates", None, "create_book_with_acquisition, create_book_copy_batch, change_book_copy_lifecycle, apply_catalog_spreadsheet RPCs")
f(P, "D8", "Catalog audit entries", None, "createSafeAction auditAction (lib/actions/action-utils.ts:116)")
f("D3", P, "Reservation queue", None, "getBookAdminDetails (copies.ts:242+); change_book_copy_lifecycle blocks on ACTIVE/READY reservations")
f(P, "D3", "Promoted reservations", None, "recover_book_copy -> release_copy (copies.ts:166)")
f("D4", P, "Open loans", None, "change_book_copy_lifecycle checks borrowing_records for the copy")
f(P, "D4", "Lost loan status", None, "change_book_copy_lifecycle sets the open loan to LOST")
f(P, "D7", "Reservation notices", None, "release_copy inserts 'Reservation Ready for Pickup'")

# ---------------- 3.0 Process Reservations ----------------
P = "3.0"
f("PAT", P, "Reservations, cancellations", "A1", "components/common/ReserveTitleButton.tsx:89; app/api/circulation/reservations/route.ts; lib/actions/reservations.ts:67")
f(P, "PAT", "Reservation status", "A2", "create_reservation_atomic returns status READY/ACTIVE + queue_position; lib/actions/reservations.ts:118")
f("D2", P, "Copy availability", None, "create_reservation_atomic (NO_CIRCULATING_COPIES, BOOK_ARCHIVED)")
f(P, "D2", "Copy hold status", None, "create_reservation_atomic sets copy RESERVED; release_copy on cancel")
f("D4", P, "Overdue loans, unpaid fines", None, "create_reservation_atomic BORROWING_BLOCKED check")
f("D3", P, "Reservation queue, expiries", None, "create_reservation_atomic DUPLICATE / RESERVATION_LIMIT checks")
f(P, "D3", "Reservation records", None, "expiry: lib/notifications.ts:233-245 (READY past hold_expires_at -> EXPIRED, release_copy); create_reservation_atomic insert; cancelReservation; compress_reservation_queue")
f("D6", P, "Reservation rules", None, "system_settings reservation limit and hold expiry days")
f(P, "D7", "Reservation notices", None, "expiry notice lib/notifications.ts:248; release_copy inserts 'Reservation Ready for Pickup' notification (schema_clean_install.sql ~941)")
f(P, "D8", "Reservation audit entries", None, "app/api/circulation/reservations/route.ts:83 (create); lib/actions/reservations.ts:113 auditAction cancel")

# ---------------- 4.0 Process Circulation and Fines ----------------
P = "4.0"
f("STF", P, "Scans, fine settlements", "B1", "lib/actions/circulation.ts:263 checkoutBook, :418 returnBook; lib/actions/history.ts:315 settleBorrowingFine (manage_circulation)")
f(P, "STF", "Circulation results, logs", "B2", "lib/actions/circulation.ts:124 resolveScan; lib/actions/history.ts:76 getBorrowingHistory")
f("LIB", P, "Scans, settlements, overrides", "C1", "lib/actions/circulation.ts:289 override (librarian and super admin only)")
f(P, "LIB", "Circulation results, logs", "C2", "lib/actions/history.ts:494 getUserBorrowingHistory")
f("SA", P, "Scans, settlements, overrides", "E1", "lib/actions/circulation.ts:289")
f(P, "SA", "Circulation results, logs", "E2", "lib/actions/history.ts:76,494")
f(P, "PAT", "Borrowing history, fines", "A2", "app/(authenticated)/history (My Borrowing); lib/actions/history.ts:277 exportBorrowingHistory scope personal")
f("D1", P, "Card and account status", None, "lib/actions/circulation.ts:146-166 (card ACTIVE, account status)")
f("D2", P, "Copy status", None, "lib/actions/circulation.ts:104,220")
f(P, "D2", "Updated copy status", None, "process_qr_checkout / process_qr_return RPCs")
f("D4", P, "Loan and fine records", None, "lib/actions/circulation.ts:46; lib/fines.ts")
f(P, "D4", "Loans, returns, settled fines", None, "process_qr_checkout, process_qr_return; settleBorrowingFine (PAID/CONDONED)")
f("D3", P, "Ready reservations", None, "process_qr_checkout fulfils the borrower's READY hold")
f(P, "D3", "Reservation updates", None, "process_qr_return -> release_copy promotes next in queue")
f("D6", P, "Loan rules, fine rate", None, "lib/actions/circulation.ts:51 system_settings; overdue_fine_per_day")
f(P, "D7", "Borrow, return notices", None, "lib/actions/circulation.ts:388,566 sendNotification")
f(P, "D8", "Circulation audit entries", None, "lib/actions/circulation.ts:350,366,538 logAuditActivity")

# ---------------- 5.0 Record Library Attendance ----------------
P = "5.0"
f("STF", P, "Attendance card scans", "B1", "lib/actions/attendance.ts:94 recordAttendanceByCard (manage_attendance)")
f(P, "STF", "Attendance results, logs", "B2", "lib/actions/attendance.ts:354 getAttendanceHistory")
f("LIB", P, "Attendance card scans", "C1", "lib/actions/attendance.ts:94")
f(P, "LIB", "Attendance results, logs", "C2", "lib/actions/attendance.ts:354")
f("SA", P, "Attendance card scans", "E1", "lib/actions/attendance.ts:94")
f(P, "SA", "Attendance results, logs", "E2", "lib/actions/attendance.ts:354")
f(P, "PAT", "Attendance history", "A2", "components/layout/ProtectedNav.tsx:92 (minRole patron); getAttendanceHistory own rows")
f("D1", P, "Library card status", None, "lib/actions/attendance.ts:105-122")
f("D5", P, "Open attendance sessions", None, "lib/actions/attendance.ts:154-226")
f(P, "D5", "Time-in, time-out records", None, "lib/actions/attendance.ts:180-308 (60 s re-scan, No Log Out); auto_checkout_forgotten_attendance (lib/notifications.ts:264)")
f("D6", P, "Library closing time", None, "lib/actions/attendance.ts:59 library_closing_time")
f(P, "D7", "Attendance notices", None, "lib/actions/attendance.ts:239,285,314 sendNotification")

# ---------------- 6.0 Manage Policies and Announcements ----------------
P = "6.0"
f("LIB", P, "Policies, FAQs, announcements", "C1", "app/api/admin/policy-settings/route.ts:22 POST; app/api/notifications/bulk/route.ts")
f(P, "LIB", "Current policies", "C2", "app/(authenticated)/policies/page.tsx")
f("SA", P, "Policies, FAQs, announcements", "E1", "app/api/admin/policy-settings/route.ts:22")
f(P, "SA", "Current policies", "E2", "app/(authenticated)/policies/page.tsx")
f(P, "PAT", "Library FAQs", "A2", "student_faq_list setting shown on the dashboard (lib/actions/policy-constants.ts:108)")
f("D6", P, "Policy values", None, "app/api/admin/policy-settings/route.ts:9")
f(P, "D6", "Policy updates", None, "app/api/admin/policy-settings/route.ts:58-80")
f("D1", P, "Announcement recipients", None, "send_bulk_notifications_by_target selects profiles by audience")
f(P, "D7", "Announcements", None, "send_bulk_notifications_by_target inserts notifications")
f(P, "D8", "Policy audit entries", None, "app/api/admin/policy-settings/route.ts:137 logAuditActivity")

# ---------------- 7.0 Send Notifications and Reminders ----------------
P = "7.0"
f("SA", P, "Maintenance run, test email, read notices", "E1", "app/api/notifications/maintenance/route.ts; app/api/test-email/route.ts (super_admin only)")
f("PAT", P, "Read and cleared notices", "A1", "hooks/use-notifications.ts:203,224 is_read; :242 delete")
f(P, "PAT", "Notifications", "A2", "hooks/use-notifications.ts:37; app/(authenticated)/notifications")
f("STF", P, "Read and cleared notices", "B1", "hooks/use-notifications.ts:203-242")
f(P, "STF", "Notifications", "B2", "hooks/use-notifications.ts:37; app/(authenticated)/notifications")
f("LIB", P, "Read and cleared notices", "C1", "hooks/use-notifications.ts:203-242")
f(P, "LIB", "Notifications", "C2", "hooks/use-notifications.ts:37; app/(authenticated)/notifications")
f(P, "SA", "Notifications, maintenance results", "E2", "app/(authenticated)/notifications; runMaintenanceTasks results")
f(P, "SMTP", "Due-soon, overdue, test emails", "H1", "lib/mail.ts:138,187,235 transporter.sendMail")
f("SMTP", P, "Email send status", "H2", "lib/notifications.ts:100-110,197-205 (failed send is retried)")
f("D7", P, "Notification records", None, "hooks/use-notifications.ts:37-70")
f(P, "D7", "Due-soon, overdue notices, read flags", None, "hooks/use-notifications.ts:203-242 (read, clear); lib/notifications.ts:83,173,248 sendNotification")
f("D4", P, "Due and overdue loans", None, "lib/notifications.ts:61,128")
f(P, "D4", "Reminder flags, overdue status", None, "lib/notifications.ts:113 reminder_sent; :153 status OVERDUE")
f("D1", P, "Borrower names, emails", None, "lib/notifications.ts:61 profiles(full_name, email)")
f("D6", P, "Reminder days", None, "lib/notifications.ts:48 due_soon_reminder_days")

# ---------------- 8.0 Generate Reports and Audit Logs ----------------
P = "8.0"
f("LIB", P, "Report, audit log requests", "C1", "lib/actions/reports.ts:273 requestReport; app/api/admin/audit-logs (filters, export)")
f(P, "LIB", "Analytics, reports, audit logs", "C2", "lib/actions/analytics.ts:35; lib/report-workbook.ts; app/api/admin/audit-logs/export/route.ts")
f("SA", P, "Report, audit, archive requests", "E1", "lib/actions/reports.ts:273; app/api/admin/archive/route.ts:235 (super_admin)")
f(P, "SA", "Analytics, reports, audit logs, archive file", "E2", "app/api/admin/archive/route.ts:169 GET (Excel export)")
f("D1", P, "User records", None, "lib/actions/reports.ts:90 users dataset")
f("D2", P, "Inventory records", None, "get_analytics_summary; reports inventory dataset")
f("D4", P, "Loan records", None, "get_analytics_summary; reports borrowing dataset")
f("D5", P, "Attendance records", None, "get_analytics_summary; reports attendance dataset")
f("D6", P, "Fine rate", None, "lib/actions/reports.ts:241 overdue_fine_per_day")
f("D8", P, "Audit log entries", None, "app/api/admin/audit-logs/route.ts (librarians do not see super admin actions)")
f(P, "D4", "Archived loans", None, "archive_old_logs RPC (app/api/admin/archive/route.ts:249)")
f(P, "D5", "Archived attendance", None, "archive_old_logs RPC")
f(P, "D8", "Report, archive audit entries", None, "lib/actions/reports.ts:266 report_generated; app/api/admin/archive/route.ts:271 logAuditActivity")


def kind(node):
    if node in ENTITIES:
        return "entity"
    if node in STORES:
        return "store"
    if node in PROCESSES:
        return "process"
    raise KeyError(node)


def name(node):
    return ENTITIES.get(node) or STORES.get(node) or PROCESSES.get(node)
