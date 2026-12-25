# UX laws in Lumina

What each UX law asks for, and where Lumina follows it. Every page and the main flows (borrow, return, reserve, cancel, copies, approve an account) were checked against this list on 2026-12-25. "Where it was checked" below says which screens and which browsers.

The capstone paper is the spec. Names, steps, limits and roles that it describes stay as they are, even where a law would allow something shorter.

Sources: [Laws of UX](https://lawsofux.com/) for the first table, [Shneiderman's Eight Golden Rules](https://www.cs.umd.edu/users/ben/goldenrules.html), [Nielsen's 10 heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/), [response-time limits](https://www.nngroup.com/articles/response-times-3-important-limits/) and [WCAG 2.2](https://www.w3.org/TR/WCAG22/).

## Laws of UX

| Law | What it asks for | Where Lumina follows it |
| --- | --- | --- |
| Aesthetic-Usability Effect | A tidy look makes people more patient and more trusting | One set of cards, badges, buttons and spacing on every page |
| Choice Overload | Fewer options at a time | Filters sit in a panel; an empty list offers one next step |
| Chunking | Group information into small sets | Add Book has three titled sections; the menu is split into Daily, Records, Manage and Admin |
| Cognitive Bias | People read a screen through habit and first impressions | Badges use words as well as colour; the settlement choices are named by their result |
| Cognitive Load | Remove what does not help the task | The desk no longer repeats "Patron verified" in a pop-up; a returned book shows its state once |
| Doherty Threshold | Answer within 400 ms | Buttons change at once to "Saving..." or "Reserving..."; menu links show they are loading |
| Fitts's Law | Large, near targets are faster | A reservation card opens from anywhere on it; touch targets are at least 44 px and small links at least 24 px |
| Flow | Do not break the user's concentration | The scan field is ready after every step, and a refused code is selected so the next scan replaces it |
| Goal-Gradient Effect | Show how close the end is | The desk shows its steps and marks the finished ones |
| Hick's Law | More and harder choices take longer | One strong button per step; Override appears only for a blocked patron |
| Jakob's Law | Work like the sites people already know | Text that looks like a link is one: the charts say "Select a point for details" in plain text; search on top, filters beside it, account menu at the bottom of the sidebar, underlined links |
| Law of Common Region | A shared border means "together" | Reserve or Cancel Reservation sits in the same card as the book's availability |
| Law of Proximity | Near means related | Errors appear beside the field that caused them, also for a wrong file, photo, date range or repeated name |
| Law of Prägnanz | People see the simplest shape | Plain cards and rows, one icon for each meaning |
| Law of Similarity | The same look means the same behaviour | Borrow and reservation cards both open the book; the Institutional ID no longer looks like a field |
| Law of Uniform Connectedness | Lines and shared shapes link things | Lines connect the desk's steps; the Cards and Table buttons share one frame |
| Mental Model | Match what people already expect | Example codes look like the real ones; search hints name only what that role can search |
| Miller's Law | Short-term memory holds little | Lists come in pages; long codes are split with dashes |
| Occam's Razor | The simplest version that works | Only high priority is marked on a notification; repeated icons and labels are gone |
| Paradox of the Active User | People start without reading instructions | A one-line hint under the scan field; empty lists say what will appear there |
| Pareto Principle | Most use comes from a few actions | Scanning, search and pending tasks come first on their pages |
| Parkinson's Law | Work grows to fill its time | Get Details fills in a book from its ISBN; the desk needs one scan per step |
| Peak-End Rule | People remember the best or worst moment and the end | The last desk screen says who has which book and when to return it, or what happened to the penalty |
| Postel's Law | Accept many forms, give back one | Phone numbers can be pasted with dashes or +63; a card number, patron ID or accession number can be typed |
| Selective Attention | People ignore what is not part of their task | Desk errors stay in the task area; no stack of pop-ups covers the form |
| Serial Position Effect | First and last items are remembered best | Dashboard comes first in the menu and the account menu last |
| Tesler's Law | Some complexity must stay; the system should carry it | Due dates, penalties and queue places are worked out for the user |
| Von Restorff Effect | The item that differs is noticed | An active borrow is plain, so Due today and Overdue stand out; the Overdue task is red |
| Working Memory | Do not make people remember between screens | The verified patron stays on screen while the book is scanned; a ready reservation shows its pickup date |
| Zeigarnik Effect | Unfinished tasks stay in mind | The Action Center counts pending tasks; the Unread tab shows its number; the save bar lists unsaved fields |

## Related principles

| Principle | Where Lumina follows it |
| --- | --- |
| Visibility of system status (Nielsen), informative feedback (Shneiderman) | Saving, loading, unsaved and pending states are always shown |
| Match with the real world | "Shelf location", "Number of copies", "Send reminders now" and "Could not sign you in" replaced system words |
| User control, easy reversal | Discard undoes unsaved profile edits; Start over is always at the desk; archiving can be undone |
| Consistency and standards, least astonishment | An open visit is "Still in library" on the dashboard and in the logs; "Not recorded" is used for every missing book detail; Save Changes stays off until something changes |
| Error prevention, default effect | For a blocked patron the strong button is the safe one, Start over; archiving asks first and its button says "Yes, archive" |
| Recognition over recall | Availability reads "2 / 3 left", not only "2 / 3" |
| Flexibility, shortcuts for frequent users | Barcode reader, typing or camera all work at the desk; Ctrl+B folds the sidebar |
| Helping users fix errors | Messages say what is wrong and what to do; the cursor moves to the first field to correct, and the page scrolls to it on every browser; at the reservation limit the message says where to cancel one |
| Help and documentation | "?" hints beside unusual fields; Support & FAQs on the dashboard |
| Dialogs that yield closure | Each desk task ends on its own screen with one button for the next one |
| Response times (0.1 s, 1 s, 10 s) | Instant button feedback, page placeholders, and progress for long imports |
| Closure, continuity, figure and ground, common fate (Gestalt) | Rows line up in columns, dialogs dim the page behind them, a card moves as one |
| Steering Law | Menus open on click, so there is no narrow path to follow with the mouse |
| Progressive disclosure | Acquisition details, date ranges and other information open when asked for |
| Endowed progress | A new account is told its remaining step before it submits the form |
| Loss aversion | Leaving with unsaved changes asks first |
| Banner blindness | Announcements can be dismissed, and only the newest unread one shows |
| Label in name (WCAG 2.2, 2.5.3) | The phone catalog button is called "Filters & Sort", as it reads, so voice control can find it |
| Target size (WCAG 2.2, 2.5.8) | At least 24 px everywhere, 44 px on touch screens |

## Where it was checked

On a local copy with made-up data, at phone (390 px) and laptop (1366 px) width, in Chrome, Safari's engine and Firefox. "Pressed 7 of 9" means that a script pressed 7 of the 9 kinds of button on the page's first view, in Chrome at laptop width, to see that each answers, has a name, and opens only pop-ups with a title and a way out. The others were hidden by an earlier press or are "Log Out" and the page arrows. "Viewed" means opened at both widths. The pop-ups, menus and drop-downs were opened too, by name, without saving, deleting or sending anything; about 85 openings per browser and width.

| Screen | Pressed (Chrome) | Viewed in all three browsers |
| --- | --- | --- |
| Home, `/demo`, sign-in error, new-account form | - | Yes |
| Public book page | - | Yes |
| Dashboard, all four roles | 7 of 9 (patron), 4 of 6 (library staff), 8 of 12 (librarian, super admin) | Yes |
| Catalog and its book page | 11 of 13 and 3 of 4 | Yes, with the phone filters |
| Circulation Desk: borrow, blocked patron, override, return, refused code | 6 of 7 | Yes |
| My Borrowing, Borrowing Logs | 13 of 14 and 12 of 13 | Yes, with the book pop-up |
| My Attendance, Attendance Logs | 4 of 5 and 7 of 9 | Yes, with Enter ID and the date range |
| Inventory, Add Book, import file | 6 of 7 and 8 of 9 | Yes |
| Book Details | 4 of 14 | Yes, with Add Copies, Edit acquisition, Copy actions, Print QR and Cancel reservation open |
| User Directory and user profile | 6 of 7 and 8 of 10 | Yes, with the filters |
| Notifications | 9 of 12 | Yes |
| Analytics | 18 of 24 | Yes, with the period menu and a records pop-up |
| Report Builder | 3 of 9 | Yes: all five reports and a custom one, Add section, Edit section, Save as a template, View as table, PDF |
| System Configuration, all seven tabs | - | Yes |
| Audit Logs and their filters | 20 of 21 | Yes, with one entry open |
| My Profile | 8 of 9 | Yes |

The buttons and links on these pages were also checked for a spoken name that contains the words they show (WCAG 2.5.3).

When the camera cannot start, the attendance scanner now shows the reason beside "Retry camera", as the Circulation Desk does. Before, only screen readers got it.

Camera scanning was tested in Chrome with a simulated camera that showed real QR codes. Library cards and book labels were read in about 0.2 seconds, also tilted and blurred, on the Circulation Desk; the attendance scanner read a card and waited for confirmation. A card that is not active and an unknown code each gave their reason under the field. One perfectly still picture of one label was not read; the same label was read at every other size, tilt and blur.

Saving was tested on the local copy by pressing the real buttons, with the mouse and with the keyboard only: a category, a new copy, acquisition details, book information, the library closing time (kept after a reload), check-in and check-out, a refused ID, and a return with its fine marked as paid. Programs and FAQs were added up to the unsaved-changes bar. That run found and fixed: a pop-up whose field takes the focus first did not give it back to the button that opened it; the copy and book forms lost the focus when they opened and closed; the attendance box did not go back to the ID field after an entry; and "Program added" showed in green before anything was saved.

Saving, renaming and updating a report template were then done by keyboard in Chrome, Safari's engine and Firefox, at phone and laptop size, and the template was still there after a reload. Rename used to lose the keyboard's place, so a new name typed right away went nowhere. The same fault was fixed in Remove template, Add section, Create a custom report, the "Archive this book?" question and Edit Info on the activation screen; the last two and Remove were checked with automated tests, not on screen.

Not pressed on screen, and covered by automated tests only: sending an announcement, and most buttons that archive, remove, reset or send.

Not checked: real phones and their cameras, emails that are really sent, live updates between two people, and signed-in pages on the live site.

## Kept on purpose

- Labels from the paper: Process, Verify, Override, Join Waitlist, Reserve for Pickup, Clear unread, Clear read, Receivable and the others. Where one is unclear, a tooltip or a hint explains it.
- The settlement choices, override reason, penalty rules and borrowing limits, because the paper defines them.

## Tests

The behaviour above is covered in `test/ui-circulation-and-history.test.tsx`, `test/ui-dashboard-layout-notifications.test.tsx`, `test/ui-catalog-and-inventory.test.tsx`, `test/ui-settings-notifications.test.tsx`, `test/user-detail-save.test.tsx`, `test/ui-book-type.test.tsx`, `test/ui-admin-and-policies.test.tsx`, `test/ui-auth-and-settings.test.tsx`, `test/input-validation-hardening.test.tsx`, `test/hooks.test.tsx`, `test/responsive-public.test.tsx`, `test/responsive-toolbars.test.tsx`, `test/app-pages-and-clients.test.tsx`, `test/analytics-modal-pagination.test.tsx`, `test/compact-pagination.test.tsx`, `test/ui-copy-lifecycle.test.tsx`, `test/ui-report-builder.test.tsx`, `test/api-catalog-and-circulation-routes.test.ts` and `lib/__tests__/focus-field.test.ts`.
