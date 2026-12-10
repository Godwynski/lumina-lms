# Batch Operations: Import and Export only

## Goal

Batch Operations opens with only two tabs, Import and Export. The batch cover upload is removed. The paper, charts, wireframes and limitations all describe exactly that, and the full test suite and typecheck pass.

Done means every box below is ticked.

## 1. System (Claude can do this)

- [ ] `components/inventory/BatchOperationsDialog.tsx`: keep the "Batch Operations" button and title; two tabs only
  - Import: file upload (title list / accession register, JSON, CSV or Excel) with a "Type an ISBN list instead" switch (`IsbnImport`)
  - Export: catalog export (Excel, CSV, JSON, copy record CSV, cover ZIP) and QR labels by accession number or range (`PrintLabelsByAccession`)
  - "Print labels" after an import still opens the QR labels part of Export
- [ ] Delete `components/inventory/CoverImport.tsx`; remove `matchCoverFiles`, `getTitlesWithoutCover`, `queueCoverLookup`, `getCoverSummary` and `lib/cover-files.ts` only if nothing else uses them
- [ ] Keep: ISBN cover fetch (Add Book, ISBN import), single cover upload (Add Book, book edit), cover ZIP export
- [ ] Tests: `test/ui-batch-operations`, `ui-catalog-and-inventory`, `mobile-layout`, `a11y-admin`, `perf-client`, `ui-inventory`; drop cover-upload tests; add tests for the two tabs, the ISBN switch and QR labels under Export
- [ ] README inventory section
- [ ] `npx vitest run --exclude '**/.claude/**'` and `npm run typecheck` pass (record counts)
- [ ] `graphify update .`

## 2. Paper text (locked: owner edits, or owner unlocks in chat)

| # | Where | Change |
|---|---|---|
| 1 | Statement of the Problem, Super Admin inventory | "cover uploads" → "automatic cover retrieval" |
| 2 | Statement of the Problem, Librarian inventory | same as 1 |
| 3 | Scope, Super Admin Inventory | "Batch Operations has two tabs. Import covers title list imports (up to 500 titles), accession register imports checked before saving, and background ISBN imports (up to 500 ISBNs). Export covers CSV, JSON, Excel, copy record, or cover ZIP exports, and QR labels by accession number or range." |
| 4 | Scope, Librarian Inventory | same as 3 |
| 5 | REQ017 | "…a Batch Operations panel with two tabs: Import, a drag-and-drop file tool that checks title lists (up to 500 titles) and accession registers (JSON, CSV, or Excel) before saving, with an option to type an ISBN list instead; and Export, which includes QR label printing by accession number or range (up to 200 labels)." |
| 6 | REQ018 (optional) | "…with automatic cover retrieval for titles with an ISBN-10 or ISBN-13." |
| 7 | Appendix, Batch Operations Screen caption | "The dialog has two tabs. Import brings in a title list or an accession register from a JSON, CSV, or Excel file, or looks up a typed list of ISBNs. Export downloads the catalog and prints QR labels by accession number or range." |
| 8 | User manual, Inventory Key Functions | "run Batch Operations (Import, with a typed ISBN list option, and Export, with QR labels)." |

No change: REQ015, REQ019, REQ048, Inventory screen caption, Catalog Data Export table, JSZip mention.

## 3. Limitation to add (after the ISBN bullet)

> • Book covers are fetched automatically only for titles with a valid ISBN-10 or ISBN-13. Older titles without a modern ISBN, recorded only by accession number (such as those imported from the accession register), do not receive a cover during batch imports. A cover can still be uploaded for these titles one book at a time from the book's details.

## 4. Figures

| Figure | Folder | Change |
|---|---|---|
| Storyboard (Wireframe): Batch Operations screen | `prototype-v34` shot `batch` | Retake after the system change (shows 5 tabs now) |
| Storyboard (Wireframe): Batch Operations Export | `prototype-v34` shot `batch2` | Retake; Export now also shows QR labels |
| Flowcharts 4.4 / 5.4 (Inventory) | `flowcharts-v41` | None. No batch cover box; "Print QR labels?" still holds (book details and Export); "Edit book, cover…" is the single upload that stays |
| Flowchart 6.6 (Library Staff) | `flowcharts-v41` | None |
| DFD 2 / 2.1 | `dfd-v9` | None. "Book metadata and cover" comes from the ISBN lookup, which stays |
| ERD 1 to 1.3 | `erd-v40` | None. No table or column changes; `cover_url` and the cover fields stay for ISBN fetch, single upload and ZIP export |

## Order

1. System change, tests, README (section 1)
2. Retake the two storyboard screenshots from the new screen
3. Paper text, limitation and the new screenshots go in together (sections 2 to 4)
