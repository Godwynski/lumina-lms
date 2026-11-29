"""Prototype figures: (screenshot key, caption title, text, matching storyboard figure).
Usage: python prototype.py SHOTS_DIR OUT_DIR   copies the screenshots in as Figure 12.png to Figure 12.25.png."""
import os, shutil, sys
INTRO = ('Figures 12 to 12.25 present the actual screens of the prototype, captured from the deployed system. The screens follow the order of the storyboard in Section 4.3, '
         'and each text names the matching wireframe. All names, identification numbers, books, and dates in the screens are sample records prepared for testing, and no personal '
         'data of actual students or personnel are shown. The Profile Completion and Pending Approval screens, which appear only while a new account is being set up, are presented in Figures 2.1 and 2.2.')
FIGS = [
 ('login', 'Log In Screen (All Roles)', 'The landing page introduces the library and provides the Sign in with Microsoft button, which accepts institutional Microsoft O365 accounts.', '2'),
 ('pdash', 'Dashboard Screen (Patron)', 'The Patron views, flips, or exports the Library Card with its QR code and reads the current borrows, reservations, and recent attendance.', '2.3'),
 ('catalog', 'Catalog Screen (Patron)', 'The Patron searches and filters the titles, reads the available and total copies of each title, and selects Reserve for Pickup. A title that is already on hold shows its Ready status and pickup date.', '2.4'),
 ('book', 'Book Details Screen (Patron)', 'The dialog shows the availability, shelf location, section, and catalog details of the selected title, together with the Reserve for Pickup button.', '2.5'),
 ('myborrow', 'My Borrowing Screen (Patron)', 'The Patron reviews the dates, status, and penalty of each loan by status tab, and exports the records to Excel or prints them.', '2.6'),
 ('myattend', 'My Attendance Screen (Patron)', 'The Patron filters personal library visits by date range and reads the check-in and check-out time of each visit.', '2.7'),
 ('notif', 'Notifications Screen (Patron)', 'The Patron switches between the All, Unread, and History tabs, filters the alerts, and clears unread or read alerts.', '2.8'),
 ('profile', 'My Profile Screen (Patron)', 'The Patron updates the photo and reads the identification number, account status, contact details, and academic program, which are read-only.', '2.9'),
 ('sdash', 'Dashboard Screen (Library Staff)', 'Library Staff view a personal Library Card and shortcuts to the modules allowed by the permissions granted to the account.', '2.3'),
 ('adash', 'Dashboard Screen (Super Administrator)', 'The Action Center lists the pending tasks, and the counters below it show the visitors for the day, active borrows, inventory, and users, followed by the recently cataloged books. The sidebar lists every module open to the role.', '2.10'),
 ('circ3', 'Circulation Desk Screen: Checkout (Super Administrator)', 'After the library card and the copy are scanned, the system shows the borrower, the copy, and the due date for checking before the checkout is confirmed.', '2.11'),
 ('ret', 'Circulation Desk Screen: Return (Super Administrator)', 'Only the copy is scanned for a return. The system finds the loan and shows the borrower, copy, and dates before the return is confirmed. An overdue fine, if any, is also shown on this screen.', '2.12'),
 ('logs', 'Borrowing Logs Screen (Super Administrator)', 'The screen lists the loans of all borrowers by status, with the borrowing date, due date, return date, and penalty. The Settlements tab keeps the paid and condoned fines.', '2.13'),
 ('attend', 'Attendance Logs Screen (Super Administrator)', 'A card is scanned or an ID is typed to record a visit. The list shows the check-in and check-out times and marks a visit closed by the system as No Log Out.', '2.14'),
 ('inv', 'Inventory Screen (Super Administrator)', 'The screen lists the titles with their category, available and total copies, and status, and opens Add Book and Batch Operations.', '2.15'),
 ('addbook', 'Add Book Screen (Super Administrator)', 'The ISBN Quick Lookup fills in the book details and cover from online book sources, and the remaining details may be typed.', '2.16'),
 ('batch', 'Batch Catalog Operations Screen (Super Administrator)', 'The dialog imports a JSON, CSV, or Excel file, looks up a list of ISBNs, or exports the catalog.', '2.17'),
 ('copies', 'Inventory Book Details Screen (Super Administrator)', 'The dialog lists each physical copy with its accession number, QR code, status, and acquisition record, and provides the Add Copies and Print all QR buttons.', '2.18'),
 ('users', 'User Directory Screen (Super Administrator)', 'The screen lists the accounts with their identification number, role, status, and academic program, and opens the profile of the selected user.', '2.19'),
 ('user', 'User Profile Screen (Super Administrator)', 'The Super Administrator views the details of an account, changes its role and status, reviews its borrowing history, and saves the changes.', '2.20'),
 ('perm', 'Access Control Screen (Super Administrator)', 'The Super Administrator turns each permission of a Library Staff account on or off: circulation, attendance, inventory, and the staff dashboard.', '2.20'),
 ('analytics', 'Analytics Screen (Super Administrator)', 'The screen summarizes the visits, loans, inventory, and active loans for the selected period, and presents charts of visiting hours, circulation trends, genres, and the most borrowed books.', '2.21'),
 ('report', 'Report Builder Screen (Super Administrator)', 'The report title, dates, and sections are set on the left, and the live preview shows the result before it is saved as a PDF, Excel, or CSV file.', '2.22'),
 ('policies', 'System Policies Screen (Super Administrator)', 'The Circulation category sets the borrowing duration, maximum number of books, daily overdue fine, and library closing time.', '2.23'),
 ('life', 'System Policies Screen: Lifecycle (Super Administrator)', 'The Lifecycle category runs the batch account reset, archives old records, dispatches pending emails, and tests the email configuration.', '2.24'),
 ('audit', 'Audit Logs Screen (Super Administrator)', 'The screen records the time, user, action, affected record, and reason of each change, and allows the entries to be searched, filtered, and exported.', '2.25'),
]
num = lambda i: '12' if i == 0 else f'12.{i}'
if __name__ == '__main__':
    for i, f in enumerate(FIGS): shutil.copy(os.path.join(sys.argv[1], f[0] + '.png'), os.path.join(sys.argv[2], f'Figure {num(i)}.png'))
