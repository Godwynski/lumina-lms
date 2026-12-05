# Lumina LMS — Browser Test Plan (manual, in order)

Run the phases **in this order**. Each phase creates the data the next one needs
(title → copy → reservation → checkout → return → fine → reports → audit).
Tick a box only when the **Expected** result is seen. Record failures with URL, role and a screenshot.

---

## Phase 0 — Setup

- [ ] Start the server with `npm run dev:demo` (not `npm run dev`, or demo sign-in disappears).
- [ ] Open `http://127.0.0.1:3000`. Use **four separate browser profiles / incognito windows**, one per role, so sessions don't overwrite each other:

| Window | Account | Role |
|---|---|---|
| A | Teresita Aquino | Super Admin |
| B | Benedict Galang | Librarian |
| C | Kaye Marasigan | Library Staff (circulation + attendance, **no** inventory) |
| D | Paolo Ian Bautista | Patron (card `DEMO-STU-001`) |

- [ ] Have ready: a phone/second screen to show the patron card QR, a printed or on-screen copy QR, a sample CSV/XLSX import file with **one invalid row**, and a cover image (JPG/PNG < limit) plus one non-image file.
- [ ] Camera permission: scanning only works on `localhost`/`127.0.0.1` or HTTPS. Allow the camera once.

---

## Phase 1 — Public / signed-out (any window, signed out)

- [ ] `/` landing page loads, no console errors. **Expected:** hero, links to sign in and demo.
- [ ] `/login` shows Microsoft institutional sign-in. **Expected:** no password field for demo accounts.
- [ ] `/demo` lists the 4 demo accounts. Click each one in its own window (A–D). **Expected:** each lands on `/dashboard` with the right role name.
- [ ] Open a protected URL while signed out (`/dashboard`, `/inventory`, `/users`). **Expected:** redirected to sign-in, no data flashes.
- [ ] `/book/<any-book-id>` (public book page, what a copy QR resolves to). **Expected:** title, cover, availability, shelf location; no staff controls.
- [ ] `/book/not-a-real-id`. **Expected:** friendly not-found, not a crash.
- [ ] `/error` (auth error page). **Expected:** readable message and a way back.
- [ ] Click a demo account 10+ times fast. **Expected:** "Too many login attempts" (rate limit, HTTP 429).

---

## Phase 2 — Patron baseline, read-only (Window D)

- [ ] **Dashboard:** announcements, FAQs, personal activity, due-soon items render.
- [ ] **My Library Card:** opens, flips, QR enlarges. **Expected:** card number `DEMO-STU-001`.
- [ ] **Catalog** (`/student-catalog`): search by title, author, ISBN; filter by category/section; change sort; change page size. **Expected:** results update, empty search shows an empty state.
- [ ] Open a title (`/student-catalog/<id>`). **Expected:** details, availability count, location, Reserve button.
- [ ] **My Borrowing** (`/history`), **My Attendance** (`/attendance`), **Notifications**, **Profile** all load.
- [ ] Sidebar shows **only**: Dashboard, Catalog, My Borrowing, My Attendance. No Circulation, Inventory, Users, Analytics, Policies, Audit.

---

## Phase 3 — Super Admin: baseline configuration (Window A)

Do this before catalog/circulation so the rules are known.

- [ ] **System Policies** (`/policies`) → **Circulation** tab: note current Borrowing Duration, Max Books, Daily Overdue Fine, Due-soon reminder days, Closing time.
- [ ] Enter an invalid value (e.g. Max Books `0` or `99`, Duration `200`). **Expected:** blocked with a validation message.
- [ ] Change one value (e.g. Max Books 5 → 2), save with an audit reason. **Expected:** commit modal + simulation panel shows impact; success toast. *(Keep it at 2 for the borrow-limit test in Phase 6, then restore in Phase 11.)*
- [ ] **Reservations** tab: note Hold expiry days and Max reservations per student.
- [ ] **Identity** tab: add, edit and remove a disposable academic program. Try an empty or over-long name. **Expected:** rejected.
- [ ] **Categories** tab: create `ZZ Test Category`, rename it, archive it, restore it. Try a duplicate name. **Expected:** duplicate rejected.
- [ ] **Support** tab: edit one FAQ. **Expected:** change visible on Patron dashboard (Window D, refresh).
- [ ] **Broadcasts** tab: preview, then send an announcement to the Patron audience. **Expected:** appears in Window D's notifications/dashboard, not in staff-only views if audience excludes them.

---

## Phase 4 — Librarian: catalog & inventory (Window B)

- [ ] **Inventory** (`/inventory`): search, filter, switch grid/table views. **Expected:** title records vs physical copies are clearly separated.
- [ ] **Add title by ISBN** (`/inventory/add`): enter a real ISBN. **Expected:** metadata auto-fills.
- [ ] Enter an invalid ISBN (wrong checksum / letters). **Expected:** validation error, nothing saved.
- [ ] Add a title **manually** (ISBN lookup with no result): fill title, author, category (`ZZ Test Category` restored above), shelf location, upload cover. Save, reopen. **Expected:** all fields persisted.
- [ ] Upload a non-image or oversized file as cover. **Expected:** rejected with a message.
- [ ] Open the new title (`/inventory/<id>`) → **Add copies** (2) with acquisition details. **Expected:** accession numbers generated, each copy has a QR.
- [ ] **Print label** for one copy; scan the printed QR with a phone. **Expected:** opens `/book/<id>` for that title.
- [ ] **Print labels by accession** range. **Expected:** correct labels only.
- [ ] Edit copy details; set one copy to **Maintenance**. **Expected:** available count drops by 1. Set it back to Available.
- [ ] **Record disposition** on a disposable copy (e.g. Lost/Withdrawn). **Expected:** copy no longer borrowable.
- [ ] **Archive (soft-delete)** a disposable title, then **restore** it. **Expected:** hidden from patron catalog while archived, back after restore.
- [ ] **Imports:** Spreadsheet import → preview shows the invalid row flagged; confirm imports only valid rows. Also try **ISBN batch import**, **Register import**, **Cover import** (match files to titles).
- [ ] **Export** catalog (CSV/XLSX) and **export covers**. Open the files. **Expected:** headers + rows match screen.
- [ ] **Batch operations** on 2 selected titles (e.g. category change / labels). **Expected:** only selected rows changed.
- [ ] **Inventory report preview** renders and prints.

---

## Phase 5 — Patron reservations (Window D)

Needs: one title with an available copy (from Phase 4) and one title with **all** copies borrowed or unavailable.

- [ ] Reserve the **available** title. **Expected:** status "Ready for pickup" (hold), shown on dashboard.
- [ ] Reserve the **unavailable** title. **Expected:** queued with a position.
- [ ] Reserve the same title twice. **Expected:** blocked.
- [ ] Exceed max reservations per student. **Expected:** blocked with the policy limit in the message.
- [ ] Cancel one disposable reservation. **Expected:** confirm dialog → status Cancelled; queue positions of others shift.
- [ ] Window B: the title's **Reservation queue panel** shows the patron in order.

---

## Phase 6 — Library Staff: circulation desk (Window C)

- [ ] `/borrow` redirects to `/circulation?mode=checkout`; `/return` to `?mode=return`.
- [ ] **Checkout:** scan (or type) patron card `DEMO-STU-001` → member preview shows name, status, current borrows → scan copy QR → confirm due date (= today + Borrowing Duration) → checkout. **Expected:** success step; copy now Borrowed.
- [ ] Use the **ready hold** from Phase 5: checkout to the same patron. **Expected:** allowed, hold fulfilled.
- [ ] Same held copy with a **different** patron. **Expected:** blocked ("reserved for another patron").
- [ ] Invalid card code; invalid copy code; copy already borrowed. **Expected:** each blocked with a clear message, nothing changes.
- [ ] Borrow past the limit (Max Books set to 2 in Phase 3). **Expected:** blocked.
- [ ] Double-click Confirm / submit twice fast. **Expected:** only **one** borrow created (idempotency).
- [ ] **Blocked borrower override:** as Staff, no override option / override refused. Switch to Window B (Librarian), override with a reason. **Expected:** allowed, reason recorded.
- [ ] **Return:** scan copy → review record → confirm. **Expected:** copy Available (or Reserved for next in queue — check the queued title's next patron gets "Ready for pickup" + notification).
- [ ] **Overdue return** (use a seeded overdue borrow): **Expected:** fine = days late × Daily Overdue Fine. Choose **Return only** → balance stays receivable.
- [ ] **Borrowing Logs** (`/history?view=logs`): filter Active / Returned / Overdue / Settled; search the demo transaction; open borrower and book details; export.
- [ ] **Settle fine** as Staff: mark **Paid** works; **Condone** is refused ("Only librarians and super admins can condone"). As Librarian (Window B): condone another fine with a reason. **Expected:** both visible in Settlements.

### Attendance (Window C)

- [ ] **Check-In**, scan the patron card. **Expected:** open visit recorded.
- [ ] Scan the same card **Check-In** again. **Expected:** blocked / handled (no duplicate open visit).
- [ ] **Check-Out**, scan again. **Expected:** visit closed with duration.
- [ ] Check-Out with no open visit. **Expected:** validation message.
- [ ] Attendance Logs: filter by date range and person; paginate. **Expected:** seeded "No Log Out" entries visible.
- [ ] Window C sidebar has **no Inventory**; open `/inventory` directly. **Expected:** denied/redirected.

---

## Phase 7 — Patron verifies the results (Window D)

- [ ] **My Borrowing:** active borrow with correct due date; returned one completed; fine shown with status.
- [ ] Download / print personal borrowing history. **Expected:** only this patron's rows.
- [ ] **My Attendance:** the visit from Phase 6.
- [ ] **Notifications:** checkout, hold ready, broadcast present. Filter by type and read status; mark one read; mark all read. **Expected:** bell unread count updates instantly.
- [ ] **Profile:** change avatar (valid image), remove avatar; try an invalid file. **Expected:** invalid rejected.

---

## Phase 8 — Users & onboarding (Windows A, B, D)

- [ ] Window B → **User Directory** (`/users`): search by name, email, student ID; filter by role/status.
- [ ] Open a **pending** applicant (`/users/<id>`): review onboarding details, **activate**. **Expected:** that user can now sign in and reach dashboard; before activation they see the "Account pending" screen.
- [ ] A new active patron with incomplete profile is sent to **onboarding** first; submit with a missing required field (blocked), then valid. **Expected:** lands on dashboard.
- [ ] Open a user's borrowing history section.
- [ ] As Librarian, try to change a role or grant staff permissions. **Expected:** not allowed (Super Admin only).
- [ ] Window A (Super Admin): open Kaye Marasigan → grant **manage_inventory**. Refresh Window C. **Expected:** Inventory appears. Revoke it. **Expected:** gone again.
- [ ] Deactivate / suspend a **disposable** user. **Expected:** that session is blocked on next request. Reactivate.

---

## Phase 9 — Analytics & reports (Window B, then C, D)

- [ ] **Analytics** (`/analytics`): Visits, Books Borrowed, Inventory, Active Borrows cards; Peak Visiting Hours, Circulation, Genre Popularity charts.
- [ ] Change date range to one containing today's activity, then to an empty past range. **Expected:** numbers change; empty range shows empty states, not errors.
- [ ] Invalid range (end before start). **Expected:** rejected or auto-corrected.
- [ ] Excel export and print of analytics. Open the file.
- [ ] **Report Builder** (`/analytics/reports`): add Attendance, Borrowing, Inventory, Users sections; switch chart/table; reorder; preview; save template; reopen; export Excel, print/PDF, per-section CSV.
- [ ] Window C (Staff): only permitted datasets offered.
- [ ] Window D (Patron): `/analytics`, `/analytics/reports` directly. **Expected:** denied.

---

## Phase 10 — Audit logs (Window B, then A)

- [ ] **Audit Logs** (`/audit`): every earlier action is listed — policy change, category edits, title create/archive/restore, copy status, checkout, return, override, condone, permission grant, sign-ins (incl. failed).
- [ ] Filter by action, subject, actor, date; search; expand an entry. **Expected:** actor, timestamp, before/after details.
- [ ] Export filtered logs as CSV, JSON, XLSX with selected columns. Open each.
- [ ] Compare Librarian vs Super Admin visibility on a known Super Admin event.

---

## Phase 11 — Super Admin maintenance & cleanup (Window A)

- [ ] **Policies → Lifecycle:** open Annual reset and Archive. **Expected:** confirmation shows the impact; **only run on a disposable dataset.**
- [ ] Notification maintenance; send a **test email** to an approved test inbox (if mail is configured).
- [ ] **Restore** every policy changed in Phase 3 (Max Books back to 5) with an audit reason.
- [ ] Delete/archive the disposable category, program, titles and users created during testing.

---

## Phase 12 — Security & permission sweep (all windows)

For each role, paste these URLs directly; the result must match the sidebar.

| URL | Patron | Staff | Librarian | Super Admin |
|---|---|---|---|---|
| `/circulation` | ✗ | ✓ | ✓ | ✓ |
| `/inventory`, `/inventory/add` | ✗ | ✗ (default) | ✓ | ✓ |
| `/users`, `/users/<id>` | ✗ | ✗ | ✓ | ✓ |
| `/analytics`, `/policies`, `/audit` | ✗ | ✗ | ✓ | ✓ |
| `/history?view=logs`, `/attendance?view=logs` | own only | ✓ | ✓ | ✓ |

- [ ] As Patron, open another user's `/users/<id>` or change an id in any URL. **Expected:** no other person's data.
- [ ] In DevTools console as Patron, `fetch('/api/users')`, `fetch('/api/admin/audit-logs')`, `fetch('/api/admin/policy-settings', {method:'POST'})`. **Expected:** 401/403, no data.
- [ ] `fetch('/api/cron')` without the secret. **Expected:** 401.
- [ ] Type `<script>alert(1)</script>` into search boxes, title, FAQ, broadcast, remarks. **Expected:** shown as text, never executes.
- [ ] Very long input (5,000 chars) in name/search fields. **Expected:** rejected or trimmed, no crash.
- [ ] Sign out → press Back. **Expected:** protected pages don't show cached data; sign-in required.

---

## Phase 13 — Cross-cutting UI checks (any role)

- [ ] Phone width (375 px) and tablet: sidebar collapses, tables scroll, circulation wizard usable.
- [ ] Dark mode: text readable, charts visible, badges contrast.
- [ ] Keyboard only: Tab through sign-in, catalog search, circulation; focus ring visible; dialogs close with Esc.
- [ ] Slow network (DevTools → Slow 4G): loading skeletons show, no double submits.
- [ ] Console has no red errors on any page visited.

---

**Done when:** every box is ticked or a failure is logged with URL, role, steps and screenshot.
