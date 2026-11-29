"""Prototype figures grouped by role. Texts of the screens already in v16 are reused from prototype-v16.
Usage: python prototype.py SHOTS_DIR OUT_DIR   copies the screenshots in as Figure 12.png, Figure 12.1.png ..."""
import importlib.util, os, shutil, sys
_p = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../prototype-v16/source/prototype.py')
_s = importlib.util.spec_from_file_location('prototype_v16', _p); V16 = importlib.util.module_from_spec(_s); _s.loader.exec_module(V16)
_T = {k: (k, t, x) for k, t, x, _ in V16.FIGS}
old = lambda *ks: [_T[k] for k in ks]
L, S = ' (Librarian)', ' (Library Staff)'
INTRO = ('The prototype shows the actual screens of Lumina, captured from the deployed system and grouped by user role. A screen that is the same for another role is not repeated; the text under each '
         'role names the modules shown elsewhere. All names, identification numbers, books, and dates in the screens are sample records prepared for testing, and no personal data of actual students or '
         'personnel are shown. The Profile Completion and Pending Approval screens, which appear only while a new account is being set up, are not included.')
ROLES = [
 ('Log In', 'All users enter the system through the same page.', old('login')),
 ('Super Administrator', 'The Super Administrator has access to all management modules. The Catalog, Notifications, and My Profile screens are the same as those shown under Patron.',
  old('adash', 'circ3', 'ret', 'logs', 'attend', 'inv', 'addbook', 'batch', 'copies', 'users', 'user', 'perm', 'analytics', 'report', 'policies', 'life', 'audit')),
 ('Librarian', 'The Librarian uses the same management modules as the Super Administrator, except for the restrictions stated below. The other modules are the same as those shown under Super Administrator and Patron, and actions of the Super Administrator are hidden from the Audit Logs of the Librarian.', [
  ('l_dash', 'Dashboard Screen' + L, 'The Librarian reads the pending tasks in the Action Center, the summary counters, the recently cataloged books, and the Library Card, and opens the other modules from the sidebar.'),
  ('l_circ', 'Circulation Desk Screen: Checkout' + L, 'The Librarian checks the borrower, the copy, and the due date before confirming the checkout. Returns follow the steps shown under Super Administrator.'),
  ('l_inv', 'Inventory Screen' + L, 'The Librarian searches and filters the titles, reads the available and total copies, and opens Add Book and Batch Operations.'),
  ('l_users', 'User Directory Screen' + L, 'The Librarian views the accounts of Patrons, Library Staff, and Librarians. Super Administrator accounts are not listed.'),
  ('l_user', 'User Profile Screen' + L, 'The Librarian views the details and borrowing history of an account and changes its status. The role is locked, and the Manage Assistant Permissions and Archive buttons of the Super Administrator are not shown.'),
  ('l_an', 'Analytics Screen' + L, 'The Librarian reads the visits, loans, inventory, and active loans for the selected period, views the charts, and opens the Report Builder.'),
  ('l_pol', 'System Policies Screen' + L, 'The Librarian sets the circulation, reservation, identity, category, broadcast, and support rules. The Lifecycle category is not shown.')]),
 ('Library Staff', 'Library Staff use only the modules allowed by the permissions granted to the account. The Catalog, My Borrowing, My Attendance, Notifications, and My Profile screens are the same as those shown under Patron.',
  old('sdash') + [
  ('s_circ', 'Circulation Desk Screen' + S, 'With circulation permission, Library Staff scan or type the library card and the copy, or use the optional camera, to process a checkout or a return.'),
  ('s_logs', 'Borrowing Logs Screen' + S, 'With circulation permission, Library Staff search the loans of all borrowers and read the dates, status, and penalty of each loan.'),
  ('s_att', 'Attendance Logs Screen' + S, 'With attendance permission, Library Staff scan a card or type an ID to record a visit and read the check-in and check-out times.'),
  ('sinv', 'Inventory Screen' + S, 'With inventory permission, Library Staff search and view the titles. The Add Book and Batch Operations buttons are not shown because the access is read-only.')]),
 ('Patron', 'Patrons search and reserve books and view their own records.', old('pdash', 'catalog', 'book', 'myborrow', 'myattend', 'notif', 'profile')),
]
FIGS = [f for r in ROLES for f in r[2]]
num = lambda i: '12' if i == 0 else f'12.{i}'
if __name__ == '__main__':
    for i, f in enumerate(FIGS): shutil.copy(os.path.join(sys.argv[1], f[0] + '.png'), os.path.join(sys.argv[2], f'Figure {num(i)}.png'))
    print(len(FIGS))
