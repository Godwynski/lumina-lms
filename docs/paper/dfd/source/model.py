"""Single source of truth for the Lumina LMS Level 0 and Level 1 DFDs.

Every flow carries the code reference that proves it. The renderer, the
balancing matrix and the validation checks are all generated from this file.
"""

ENTITIES = {
    "PAT": "Patron",
    "PER": "Library Personnel",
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

# Library Personnel = Library Staff, Librarian and Super Administrator. Their differences are access
# permissions (who may do what), which a DFD does not model; the data they exchange is the same kind.
# Role limits are listed in ROLE_NOTES and in the balancing matrix.
ROLE_NOTES = {
    "Account changes": "Librarian: approve, deactivate, edit profiles. Super Administrator only: roles, permissions, suspend/archive, annual reset.",
    "Book and copy data": "Librarian and Super Administrator only; Library Staff (manage_inventory) view inventory and QR labels read-only.",
    "Scans, fine settlements": "Library Staff need manage_circulation; overrides of borrowing blocks are Librarian and Super Administrator only.",
    "Attendance scans": "Library Staff need manage_attendance.",
    "Policies, announcements": "Librarian and Super Administrator only.",
    "Read notices, maintenance": "Maintenance run and test email are Super Administrator only.",
    "Report, archive requests": "Reports and audit logs: Librarian and Super Administrator. Archive: Super Administrator only.",
}

# Level 0 flows: (id, entity, direction, label). direction "in" = into the system.
L0 = [
    ("A1", "PAT", "in", "Sign-in and profile data, catalog searches, reservation requests, read and cleared notices"),
    ("A2", "PAT", "out", "Account status, library card, book availability, reservation status, loans and fines, attendance history, library FAQs, notifications"),
    ("B1", "PER", "in", "Sign-in, account changes, book and copy data, circulation and attendance scans, fine settlements, policies, announcements, maintenance, report and archive requests, read notices"),
    ("B2", "PER", "out", "Access status, user records, inventory and QR labels, circulation and attendance results, current policies, notifications, reports, audit logs, archives"),
    ("F1", "MS", "out", "Authentication request"),
    ("F2", "MS", "in", "Verified identity"),
    ("G1", "META", "out", "ISBN lookup request"),
    ("G2", "META", "in", "Book metadata and cover"),
    ("H1", "SMTP", "out", "Reminder and test emails"),
    ("H2", "SMTP", "in", "Email send status"),
]

# Data stores read for reference data whose arrows are left out of the drawing (stated in the legend).
OMITTED_READS = [("D6", "1.0", "Academic programs"), ("D6", "3.0", "Reservation rules"), ("D6", "4.0", "Loan rules, fine rate"),
                 ("D6", "5.0", "Library closing time"), ("D6", "7.0", "Reminder days"), ("D6", "8.0", "Fine rate")]

F = []


def f(src, dst, label, l0=None, ref=""):
    F.append(dict(src=src, dst=dst, label=label, l0=l0, ref=ref))


P = "1.0"
f("PAT", P, "Sign-in, profile data", "A1", "components/hero.tsx:30; lib/actions/onboarding.ts:32; lib/actions/profile.ts:10")
f(P, "PAT", "Account status, card", "A2", "lib/auth/permissions.ts:93; app/(auth)/callback/route.ts")
f("PER", P, "Sign-in, account changes", "B1", "app/api/users/route.ts:20 PATCH; app/api/admin/annual-reset/route.ts")
f(P, "PER", "Access status, user records", "B2", "lib/actions/users.ts:25 getUsers")
f(P, "MS", "Authentication request", "F1", "components/hero.tsx:30 provider azure")
f("MS", P, "Verified identity", "F2", "app/(auth)/callback/route.ts exchangeCodeForSession; handle_new_user")
f("D1", P, "Account records", None, "lib/auth-helpers.ts:59 getMe")
f(P, "D1", "Account updates", None, "handle_new_user (PENDING profile + card); app/api/users/route.ts:115-140")
f(P, "D8", "Audit entries", None, "app/api/users/route.ts:119,239; onboarding.ts:77; profile.ts:51")

P = "2.0"
f("PAT", P, "Catalog searches", "A1", "student-catalog/page.tsx:72; books-core.ts:124")
f(P, "PAT", "Book availability", "A2", "public-catalog.ts:30; reservations.ts:7")
f("PER", P, "Book and copy data", "B1", "catalog/books.ts:40-146; copies.ts:60-201; api/admin/categories")
f(P, "PER", "Inventory, QR labels", "B2", "catalog/import-export.ts:55,119; inventory pages")
f(P, "META", "ISBN lookup request", "G1", "lib/isbn-lookup.ts:62-106")
f("META", P, "Book metadata, cover", "G2", "lib/isbn-lookup.ts:78; catalog-import-worker.ts")
f("D2", P, "Catalog records", None, "copies.ts:242 getBookAdminDetails")
f(P, "D2", "Catalog updates", None, "create_book_with_acquisition, create_book_copy_batch, change_book_copy_lifecycle")
f(P, "D8", "Audit entries", None, "action-utils.ts:116 auditAction")

P = "3.0"
f("PAT", P, "Reservation requests", "A1", "ReserveTitleButton.tsx:89; api/circulation/reservations; reservations.ts:67 cancel")
f(P, "PAT", "Reservation status", "A2", "create_reservation_atomic (READY/ACTIVE, queue position)")
f("D2", P, "Copy availability", None, "create_reservation_atomic")
f(P, "D2", "Copy hold status", None, "create_reservation_atomic; release_copy")
f("D3", P, "Reservation queue", None, "create_reservation_atomic; notifications.ts:233 expiry")
f(P, "D3", "Reservation updates", None, "insert, cancel, expire (notifications.ts:240)")
f("D4", P, "Borrowing blocks", None, "create_reservation_atomic BORROWING_BLOCKED")
f(P, "D7", "Reservation notices", None, "release_copy 'Ready for Pickup'; notifications.ts:248 expired")
f(P, "D8", "Audit entries", None, "api/circulation/reservations/route.ts:83; reservations.ts:113")

P = "4.0"
f("PER", P, "Scans, fine settlements", "B1", "circulation.ts:263,418; history.ts:315; override circulation.ts:289")
f(P, "PER", "Circulation results", "B2", "circulation.ts:124 resolveScan; history.ts:76,494")
f(P, "PAT", "Loans and fines", "A2", "history page; history.ts:277 personal export")
f("D1", P, "Card status", None, "circulation.ts:146-166")
f("D2", P, "Copy status", None, "circulation.ts:104,220")
f(P, "D2", "Copy status updates", None, "process_qr_checkout / process_qr_return")
f(P, "D3", "Fulfilled reservations", None, "process_qr_checkout fulfils READY hold; return -> release_copy promotes next")
f("D4", P, "Loan records", None, "circulation.ts:46; lib/fines.ts")
f(P, "D4", "Loan, fine updates", None, "process_qr_checkout/return; settleBorrowingFine")
f(P, "D7", "Circulation notices", None, "circulation.ts:388,566")
f(P, "D8", "Audit entries", None, "circulation.ts:350,366,538")

P = "5.0"
f("PER", P, "Attendance scans", "B1", "attendance.ts:94 recordAttendanceByCard")
f(P, "PER", "Attendance results", "B2", "attendance.ts:354 getAttendanceHistory")
f(P, "PAT", "Attendance history", "A2", "ProtectedNav.tsx:92; attendance.ts:354 own rows")
f("D1", P, "Card status", None, "attendance.ts:105-122")
f("D5", P, "Open sessions", None, "attendance.ts:154-226")
f(P, "D5", "Attendance updates", None, "attendance.ts:180-308; auto_checkout_forgotten_attendance")
f(P, "D7", "Attendance notices", None, "attendance.ts:239,285,314")

P = "6.0"
f("PER", P, "Policies, announcements", "B1", "api/admin/policy-settings POST; api/notifications/bulk")
f(P, "PER", "Current policies", "B2", "app/(authenticated)/policies/page.tsx")
f(P, "PAT", "Library FAQs", "A2", "student_faq_list on dashboard")
f("D6", P, "Policy values", None, "policy-settings/route.ts:9")
f(P, "D6", "Policy updates", None, "policy-settings/route.ts:58-80")
f(P, "D7", "Announcements", None, "send_bulk_notifications_by_target")
f(P, "D8", "Audit entries", None, "policy-settings/route.ts:137")

P = "7.0"
f("PAT", P, "Read, cleared notices", "A1", "hooks/use-notifications.ts:203-242")
f(P, "PAT", "Notifications", "A2", "hooks/use-notifications.ts:37")
f("PER", P, "Read notices, maintenance", "B1", "use-notifications.ts:203-242; api/notifications/maintenance; api/test-email")
f(P, "PER", "Notifications", "B2", "hooks/use-notifications.ts:37")
f(P, "SMTP", "Reminder and test emails", "H1", "lib/mail.ts:138,187,235")
f("SMTP", P, "Email send status", "H2", "notifications.ts:100-110,197-205")
f("D7", P, "Notification records", None, "use-notifications.ts:37-70")
f(P, "D7", "Notices, read flags", None, "notifications.ts:83,173; use-notifications.ts:203-242")
f("D4", P, "Due and overdue loans", None, "notifications.ts:61,128")
f(P, "D4", "Reminder, overdue flags", None, "notifications.ts:113,153")
f("D1", P, "Borrower emails", None, "notifications.ts:61")

P = "8.0"
f("PER", P, "Report, archive requests", "B1", "reports.ts:273; api/admin/audit-logs; api/admin/archive")
f(P, "PER", "Reports, audit logs, archives", "B2", "analytics.ts:35; report-workbook.ts; audit-logs/export; archive GET")
f("D1", P, "User records", None, "reports.ts:90")
f("D2", P, "Inventory records", None, "get_analytics_summary; reports")
f("D4", P, "Loan records", None, "get_analytics_summary; reports")
f("D5", P, "Attendance records", None, "get_analytics_summary; reports")
f("D8", P, "Audit log entries", None, "api/admin/audit-logs/route.ts")
f(P, "D4", "Archived loans", None, "archive_old_logs")
f(P, "D5", "Archived attendance", None, "archive_old_logs")
f(P, "D8", "Audit entries", None, "reports.ts:266; archive/route.ts:271")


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
