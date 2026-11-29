# Diagrams handoff (read this first)

For a local Claude Code session working in `D:\Documents\Projects\thesis`. This explains how every figure in the Capstone 2 manuscript was made, how to rebuild it, and how it goes into the Word file. Last updated 2026-11-29.

## 1. Ground rules (from Godwyn and the panel)

- Read app code only for diagrams. Do not change the app or the database.
- The paper is **Microsoft 365 login only**. Demo login is dev-only and never appears in a figure or the manuscript.
- **Four roles stay separate**: Patron, Library Staff, Librarian, Super Admin (manuscript spells it "Super Administrator"). No merged "staff" box.
- Panel only wants **DFD Level 0 and Level 1**. No Level 2.
- Manuscript edits are **tracked changes** (deletions = red strikethrough, insertions = red underline). Formal academic tone, no "we" / "our".
- Favor speed: reuse the existing Python generators, ship a first version, then refine.
- Specific Problems, Objectives and Scope must match one to one, in requirements order (if a figure change touches them).

## 2. Where things live

| What | Path |
|---|---|
| Manuscripts | `docs\paper\CAPSTONE-2-MANUSCRIPT-revised-tracked-v1.docx` ... `-v19.docx` (**v19 is newest, tracked on top of v18 accepted; `CAPSTONE-2-MANUSCRIPT-v19-CLEAN.docx` is v19 accepted**; see the change log and `MISSING-ITEMS.md`) |
| Change log | `docs\paper\capstone-2-manuscript-change-log.md` |
| **Current DFDs (v2)** | `docs\paper\dfd-v2\` |
| DFD v2 generator | `docs\paper\dfd-v2\source\` |
| DFD balancing matrix | `docs\paper\dfd-v2\DFD Balancing Matrix.md` and `.xlsx` |
| Old DFDs (8-process, merged roles; superseded) | `docs\paper\dfd\` (also has old Implementation References, Issues and Corrections, Validation Report) |
| ERDs, flowcharts, Iterative Development Model | `docs\paper\figures\` (per-figure `.drawio` + `.png`, `README.md`) |
| ERD / flowchart generator | `docs\paper\figures\source\` (`build.sh`, `gen\gen.py`, `gen\layout.cjs`, `gen\cycle.py`, `specs\*.json`, `t\erd-groups.json`) |
| Schema the ERDs come from | `supabase\schema_clean_install.sql` |

## 3. DFD Level 0 and Level 1 (dfd-v2)

### Model
- `source\model.py` is the single source of truth (standalone, no imports). It holds:
  - `ENTITIES`: PAT Patron, LS Library Staff, LIB Librarian, SA Super Admin, MS Microsoft 365, META Book Metadata Services, SMTP Email Service.
  - `PROCESSES`: 1.0 Manage User Accounts, 2.0 Maintain Catalog, 3.0 Process Reservations, 4.0 Process Circulation, 5.0 Record Attendance, 6.0 Send Notifications, 7.0 Administer Policies and Reports.
  - `STORES` D1 to D8 (User Accounts, Catalog, Reservations, Borrowing Records, Attendance, Notifications, Library Policies, Audit Trail) and `STORE_TABLES` (which Supabase tables each store covers).
  - `F`: 69 flows. `E*` = entity flows (appear on Level 0), `I*` = internal flows (store or process to process). Each has `ref` = the code file/function it came from.
  - `L0` / `L0_PARTS` are built automatically: one composite Level 0 flow per entity per direction, whose parts are exactly the Level 1 entity flows. That is what keeps L0 and L1 balanced.
- `source\model_source.py` is the earlier working copy of the same model. **Edit `model.py`**; keep `model_source.py` in sync only if you want it as a reference.
- Role inheritance (`ROLE_RANKS` in the app: patron 1 < library_staff 2 < librarian 3 < super_admin 4): each flow is drawn from the **lowest** role allowed to do it. The figure Note says higher roles inherit lower-role flows.

### Generator files
- `level0.py`: context diagram. Lumina in the middle, PAT/LS/LIB/SA on the left, MS/META/SMTP on the right. Font 10 / 10.5 pt.
- `level1.py`: band layout, one horizontal band per process in order 1.0, 2.0, 4.0, 3.0, 6.0, 5.0, 7.0. Entities on the left, stores on the right, straight arrows, no crossings. An entity/store drawn twice gets a duplicate mark. Process-to-process flows are vertical arrows between neighbouring bands. Font 9 pt (prints about 7.2 pt at portrait width).
- `common.py`: shapes. Stores are **closed rectangles** with a D-number compartment (Godwyn read open-ended stores as "cut off").
- `drawio.py`: converts the SVG to an editable `.drawio`.
- `build.py`: builds both figures, adds **14 pt white padding** on all sides (so no corners get cut), writes `.svg`, `.drawio`, `.png`.
- `topng.js`: SVG to PNG with Playwright/Chromium, white background, scale 4.1667 = 300 dpi.
- `matrix.py`: balancing checks and the matrix report.

### Dependencies
- Python 3 with `Pillow` (`pip install pillow`) and `openpyxl` (for the matrix .xlsx).
- Node.js with Playwright: `npm i playwright` then `npx playwright install chromium` (run inside `source\` or globally).
- Optional: LibreOffice (`soffice`) and `pdftoppm` (Poppler) to preview the docx as page images.

### Commands (run inside `docs\paper\dfd-v2\source`)
```
python build.py ..            # -> ..\Figure 2 - DFD Level 0 (Context Diagram).{svg,drawio,png}
                              #    ..\Figure 2.1 - DFD Level 1.{svg,drawio,png}
python matrix.py ..           # -> ..\DFD Balancing Matrix.md / .xlsx, prints "checks OK"
```
`matrix.py` checks: Level 0 parts equal the Level 1 entity flows, every process has an input and an output, every store is both read and written, and no entity talks to a store directly. Fix the model until it says OK.

## 4. ERDs, flowcharts, Iterative Development Model (figures\)

- ERDs (Figures 1, 1.1, 1.2, 1.3, crow's foot) are generated straight from `supabase\schema_clean_install.sql`, grouped by `t\erd-groups.json` (1 Catalog & Inventory, 1.1 Circulation & Reservations, 1.2 Users, Cards & Notifications, 1.3 Administration & Archives).
- Flowcharts (Figures 3 to 7.x, ISO 5807 symbols) come from `specs\Figure*.json`. Edit the JSON to change a chart. Role letters: B Super Administrator, C Librarian, D Library Staff, E Patron.
- Layout uses ELK (`gen\layout.cjs`, needs `elkjs`).
- Dependencies: Python 3, Node.js, **draw.io desktop** (expected at `%LOCALAPPDATA%\Programs\draw.io\draw.io.exe`), Git Bash (script uses `cygpath`).
- Commands (Git Bash, inside `docs\paper\figures\source`):
```
npm install --prefix gen      # once, installs elkjs
bash build.sh                 # -> out\<Figure>.drawio and out\<Figure>.png (3x, diagram embedded in PNG)
SCHEMA=path/to/schema_clean_install.sql bash build.sh   # if the repo is elsewhere
```
- Single figure: `python -I gen/gen.py flow "specs/Figure 4.7.json" "out/Figure 4.7.drawio"`, ERDs: `python -I gen/gen.py erd <schema.sql> t/erd-groups.json out`, cycle: `python -I gen/cycle.py "out/Iterative Development Model.drawio"`, then export with draw.io: `draw.io.exe -x -f png -e -s 3 -b 12 -o out.png in.drawio`.
- Note: the old Figure 2 / 2.1 (3-part) DFD specs in `figures\` are **superseded** by `dfd-v2\`. Do not rebuild them into the paper.

## 5. Putting figures into the manuscript

### Versions
- Always start from the **newest** version (now v19). Save the result as the **next number** (v9, v10...). Never overwrite a version, and if the newest file is open in Word you could not write it anyway.
- Log every change in `capstone-2-manuscript-change-log.md`.

### How the docx is edited (Python, zip level)
A `.docx` is a zip. Scripts open `word/document.xml`, edit the XML, replace files in `word/media/`, and write a new zip. Example: `dfd-v2\source\make_v8.py`
```
python make_v8.py ..\..\CAPSTONE-2-MANUSCRIPT-revised-tracked-v6.docx ..\..\CAPSTONE-2-MANUSCRIPT-revised-tracked-v9.docx "..\Figure 2 - DFD Level 0 (Context Diagram).png" "..\Figure 2.1 - DFD Level 1.png"
```
What it does (copy and adapt for the next change):
- The new Figure 2 and 2.1 images already sit in the document as **tracked insertions** (`<w:ins w:author="Claude">` around the picture run). The old images are still there as **tracked deletions** (`<w:del>`), so the panel sees old struck out and new underlined.
- It swaps the image bytes: `word/media/image53.png` = Level 0 (relationship `rId84`), `word/media/image54.png` = Level 1 (`rId85`).
- It resizes the picture by rewriting `<wp:extent cx cy>` and `<a:ext cx cy>` (EMU, 914400 per inch), keeping aspect ratio. Limits: Level 0 max 9.3 x 5.5 in, Level 1 max 6.3 x 7.75 in.
- It rewrites the tracked Note under Figure 2.1 (8 pt italic, inside `<w:ins>`).
- Note: make_v8 was run on v6 to get v8 (v7 was a superseded intermediate). For the next change, it is cleaner to run on v8 if the target images/rIds are the same; check with `unzip -p file.docx word/document.xml | grep -o 'r:embed="rId8[45]"'`.
- New text: wrap the run in `<w:ins w:id="<unique>" w:author="Claude" w:date="<ISO date>">`. Removed text: wrap the run in `<w:del ...>` and change `<w:t>` to `<w:delText>`. Do not just delete or overwrite original text.
- Red strikethrough / underline is how Word shows those tracked changes (Review > Track Changes Options > color by author / Red). The PNGs themselves are pure white; a pink tint seen in Word is only the insertion markup and disappears when the change is accepted.

### Captions and List of Figures
- Captions use the paragraph style **FigureCaption** (e.g. "Figure 2.1" then the title). A changed caption is a tracked change too.
- The List of Figures is a field `TOC \h \z \t "Figure Caption,1"`, marked `w:dirty="true"` so Word offers to update it on open. Otherwise: right-click the list > Update Field > Update entire table.

### Page layout rules
- **Level 0 (Figure 2) on a landscape section** (page 15840 x 12240 twips, top margin 2160, others 1440).
- **Level 1 (Figure 2.1) on a portrait section** (12240 x 15840, left margin 2160 for binding, others 1440).
- Diagrams must not have cut corners: keep the 14 pt padding. A **slight overflow past the margin is OK**, but stay at least **0.25 in from the paper edge** (Figure 2 is 9.3 in wide, about 0.7 in from the edge, so it prints fine).
- PNG backgrounds pure white, 300 dpi.
- Preview check: `soffice --headless --convert-to pdf v9.docx` then `pdftoppm -r 60 -f 114 -l 118 -png v9.pdf p` (Level 0 is about page 114, Level 1 about page 118 in v8).

## 6. Conventions summary

- Gane and Sarson DFD: rectangle = external entity, rounded rectangle = process (numbered), rectangle with a D-number compartment = data store (closed box). Duplicates marked with a diagonal corner line or extra bar.
- A daily schedule is a temporal event, not an entity (triggers reservation expiry in 3.0, auto time-out in 5.0, due-soon/overdue reminders in 6.0). It is described in the Note, not drawn.
- Figure filenames: `Figure <n> - <title>.{drawio,png,svg}`.

## 7. Open items

1. The endorsement page title: should it say **ORAL** or **PROPOSAL** defense? Godwyn has not decided.
2. Whether to **accept** the figure insertions (show only the new diagrams with no tracked markup) in a v9, or keep them tracked for the panel.
3. Level 1 prints at about 7.2 pt. If the panel wants bigger text, an option is to move the D7 (policy) reads and D8 (audit) writes into the Note instead of drawing them.

## Figure numbers in v19
- ERD 1 to 1.3 (`erd-v19` for 1, 1.1, 1.3), DFD 2 to 2.1 (`dfd-v3`), flowcharts 3 to 9 (`flowcharts-v19`, all 36). The Iterative photo, wireframes, and prototype screens have no figure numbers; their image files keep the v17 names.

## Figure numbers in v17 and v18 (v15 and v16 are superseded)
- Figures 1 to 10 are as in v12 (`flowcharts-v12`; Figures 5.6 and 6.6 in `flowcharts-v17`). Figure 11 to 11.25 wireframes (`wireframes-v17`). Figure 12 to 12.25 prototype screenshots (`prototype-v16`, same file names).
- Wireframes: `wireframes-v17/source/storyboard.py`. Screenshots: `node capture.mjs OUTDIR [key ...]`, then `python prototype.py OUTDIR ..`.
- `make_v17.py` takes both, wireframe, prototype, both-role, or prototype-role (`prototype-v17`: 37 screens grouped by role). The List of Figures field ends in its last entry, so new last entries are inserted before it.
