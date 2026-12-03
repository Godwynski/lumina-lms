import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { MOCK_PROBLEM_ROWS, mockRegisterRows, mockRegisterSheets } from "@/lib/demo/register";
import {
  buildReviewWorkbook, compareWithSaved, copyOverrides, parseRegisterWorkbook, planRegisterBatches, registerBatchSchema,
  registerCategory, registerTitleKey, withoutFlagged, type RegisterParse,
} from "@/lib/register-import";

type Rows = (string | number)[][];

function workbook(sheets: { name: string; rows: Rows }[]) {
  const book = XLSX.utils.book_new();
  for (const { name, rows } of sheets) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), name);
  return XLSX.read(XLSX.write(book, { type: "array", bookType: "xlsx" }), { type: "array", cellDates: true });
}
const parse = (sheets = mockRegisterSheets()) => parseRegisterWorkbook(XLSX, workbook(sheets)) as RegisterParse;
const simple = (rows: Rows) => parse([{ name: "S", rows: [["Accession No.", "Title", "Author", "Edition", "Class.", "Call No.", "Copyright", "Shelf No."], ...rows] }]);
const find = (result: RegisterParse, number: string) => {
  const title = result.titles.find(({ copies }) => copies.some((copy) => copy.accession_number === number));
  return { title, copy: title?.copies.find((copy) => copy.accession_number === number) };
};

describe("reading the register", () => {
  it("reads every sheet with an accession column, names the others, and accounts for every row", () => {
    const result = parse();
    expect(result.sheets.map(({ name }) => name)).toEqual(["Base inventory", "New titles"]);
    expect(result.skippedSheets).toEqual(["Notes"]);
    const copies = result.titles.reduce((sum, title) => sum + title.copies.length, 0);
    expect(result.totalRows).toBe(24 + MOCK_PROBLEM_ROWS.length + 2);
    expect(copies + result.blocked.length).toBe(result.totalRows);
  });

  it("returns null for an ordinary title list and for empty sheets", () => {
    expect(parseRegisterWorkbook(XLSX, workbook([{ name: "A", rows: [["Title", "Author"], ["X", "Y"]] }]))).toBeNull();
    expect(parseRegisterWorkbook(XLSX, workbook([{ name: "A", rows: [] }]))).toBeNull();
    // A heading below the first 15 rows is not looked for.
    expect(parseRegisterWorkbook(XLSX, workbook([{ name: "A", rows: [...Array.from({ length: 15 }, () => ["x"]), ["Accession No.", "Title"]] }]))).toBeNull();
  });

  it("groups copies, keeps the most common values on the title and the differences on the copy", () => {
    const result = parse();
    const { title, copy } = find(result, "90002a");
    expect(title!.copies.map((item) => item.accession_number)).toEqual(["90001", "90002", "90002a"]);
    expect(title!.book).toEqual({
      title: "Sea Charts", author: "Cruz, Ana", edition: "Vol. 1", publisher: "Mock Press", author_number: "C11",
      copyright_text: null, published_year: 1994, section: "Reference", location: "II-B", dewey_decimal: "031", category: "General Works",
    });
    expect(copyOverrides(title!.book, copy!)).toEqual({ section: "Filipiniana", location: "V-A" });
    expect(copyOverrides(title!.book, title!.copies[0])).toEqual({});
    expect(copy!.flags).toEqual(['Publisher is spelled differently; "Mock Press" is used']);
    expect(find(result, "90004").title!.book.edition).toBe("Vol 2");
    expect(find(result, "95001").title!.book).toMatchObject({ title: "Events Planning Guide", section: "SHS Filipiniana", dewey_decimal: "004.22" });
    expect(find(result, "95002").title).toBe(find(result, "95001").title);
  });

  it.each([
    ["90005", "No author"], ["90006", "Odd copyright year: 15441"], ["90007", "Odd call number: FIL 2"], ["90008", "Unknown class: Zzz"],
    ["90009", "Columns may be shifted"], ["90011", "Shelf is blank; the title's value is used"],
  ])("flags %s: %s", (number, flag) => {
    expect(find(parse(), number).copy!.flags).toContain(flag);
  });

  it("keeps unusual years as text, unusual classes as written, and saves a missing author as No author", () => {
    const result = parse();
    expect(find(result, "90005").title!.book).toMatchObject({ author: "No author", copyright_text: "n.d.", published_year: null });
    expect(find(result, "90006").title!.book).toMatchObject({ copyright_text: "15441", published_year: null });
    expect(find(result, "90007").title!.book).toMatchObject({ copyright_text: "1998-99", published_year: 1998, section: "TR-Non-Fil" });
    expect(find(result, "90008").title!.book.section).toBe("Zzz");
    expect(find(result, "90010").copy!.flags).toEqual([]);
  });

  it("blocks rows that cannot be saved, each with a reason", () => {
    const reasons = Object.fromEntries(parse().blocked.map(({ row, reasons: list }) => [`${row.cells.accession}|${row.cells.title}`, list.join("; ")]));
    expect(reasons).toEqual({
      "|No Number": "No accession number",
      "90013|Repeated Number": "Accession number is repeated in this file",
      "90013|Repeated Number Again": "Accession number is repeated in this file",
      "90015|": "No title",
      "90016|Found": 'Title is only "Found"',
      "90 017|Space In Number": "Accession number has characters that are not allowed",
      "ACC-000001|Automatic Number": "Accession number starts with ACC-, which is given automatically",
    });
  });

  it("treats letter case as the same accession number and blocks over-long cells", () => {
    expect(simple([["12a", "One", "X"], ["12A", "Two", "X"]]).blocked).toHaveLength(2);
    expect(simple([[1, "T".repeat(501), "X"]]).blocked[0].reasons).toEqual(["Book Title is longer than 500 characters"]);
    expect(simple([[1, "T".repeat(500), "X"]]).blocked).toEqual([]);
  });

  it.each([
    ["005.13'3", "005.13'3", false], ["4.3'75", "004.3'75", false], ["005.7’13", "005.7’13", false], ["658", "658", false],
    ["321.391.2", "321.391.2", true], ["005.13'", "005.13'", true], ["5519.5", "5519.5", true],
  ])("reads call number %s as %s", (cell, saved, odd) => {
    const { title, copy } = find(simple([[1, "T", "A", "", "Reference", cell]]), "1");
    expect(title!.book.dewey_decimal).toBe(saved);
    expect(copy!.flags).toEqual(odd ? [`Odd call number: ${cell}`] : []);
  });

  it("does not trust the display format of a call number", () => {
    const sheet = XLSX.utils.aoa_to_sheet([["Accession No.", "Title", "Call No."], [1, "T", 4.22]]);
    sheet.C2.z = "0.0";
    sheet.C2.w = "4.2";
    const result = parseRegisterWorkbook(XLSX, { SheetNames: ["S"], Sheets: { S: sheet } })!;
    expect(result.titles[0].book.dewey_decimal).toBe("004.22");
  });

  it("keeps editions, years and C / C++ / C# apart, but ignores case, spacing and punctuation", () => {
    expect(simple([[1, "C", "A"], [2, "C++", "A"], [3, "C#", "A"]]).titles).toHaveLength(3);
    expect(simple([[1, "Algebra", "A", "2nd Edition"], [2, "algebra ", "A.", "2nd ed."], [3, "Algebra", "A", "3rd Edition"]]).titles).toHaveLength(2);
    expect(registerTitleKey({ title: "T", author: "A", published_year: 1999 })).not.toBe(registerTitleKey({ title: "T", author: "A", published_year: 2000 }));
    expect(registerTitleKey({ title: "T", author: "A", copyright_text: "n.d.", published_year: null })).not.toBe(registerTitleKey({ title: "T", author: "A" }));
  });

  it.each([
    ["004.22", "", "Computer Science"], ["031", "", "General Works"], ["150", "", "Philosophy & Ethics"], ["330.1", "", "Business & Economics"],
    ["371", "", "Education"], ["345", "", "Law & Politics"], ["512", "", "Mathematics"], ["610", "", "Health & Medicine"],
    ["658", "", "Business & Economics"], ["999", "", "History & Biography"], ["", "Fiction", "Literature & Fiction"], ["", "Reference", null], ["FIL 2", "", null],
  ])("puts call number %s, class %s in %s", (call, section, category) => {
    expect(registerCategory(call, section)).toBe(category);
  });
});

describe("before saving", () => {
  it("splits a single title only when its copies exceed the server batch ceiling", () => {
    const parsed = parse([{ name: "S", rows: [["Accession No.", "Title", "Author"],
      ...Array.from({ length: 1_001 }, (_, index) => [String(index + 1), "Library Maps", "A. Reyes"])] }]);
    const batches = planRegisterBatches(parsed.titles);
    expect(batches.map((batch) => batch[0].copies.length)).toEqual([400, 400, 201]);
    expect(batches.flatMap((batch) => batch[0].copies)).toEqual(parsed.titles[0].copies);
    expect(batches.every((batch) => batch[0].book === parsed.titles[0].book)).toBe(true);
  });
  it("skips copies already saved and blocks numbers used by another title", () => {
    const result = parse();
    const book = find(result, "90001").title!.book;
    const checked = compareWithSaved(result, [
      { accession_number: "90001", title: book.title, titleKey: registerTitleKey(book) },
      { accession_number: "90002A", title: "SEA CHARTS", titleKey: "edited later" },
      { accession_number: "90010", title: "Something Else", titleKey: "other" },
    ]);
    expect(checked.alreadySaved).toBe(2);
    expect(checked.blocked).toHaveLength(result.blocked.length + 1);
    expect(checked.blocked.at(-1)!.reasons).toEqual(['Accession number is already used by "Something Else"']);
    expect(checked.titles.find((title) => title.book.title === "Sea Charts" && title.book.edition === "Vol. 1")!.copies.map((copy) => copy.accession_number)).toEqual(["90002"]);
  });

  it("holds back only flagged copies", () => {
    const { titles } = parse();
    const kept = withoutFlagged(titles);
    expect(kept.flatMap(({ copies }) => copies).every((copy) => !copy.flags.length)).toBe(true);
    expect(kept.find((title) => title.book.title === "Blank Shelf")!.copies.map((copy) => copy.accession_number)).toEqual(["90010"]);
    expect(kept.some((title) => title.book.title === "Unsigned Pamphlet")).toBe(false);
  });

  it("plans batches that never split a title, including one larger than the limit", () => {
    const { titles } = parse([{ name: "S", rows: [["Accession No.", "Title", "Author"], ...[3, 2, 9, 1].flatMap((copies, t) =>
      Array.from({ length: copies }, (_, c) => [t * 100 + c + 1, `T${t}`, "A"]))] }]);
    const batches = planRegisterBatches(titles, 5);
    expect(batches.map((batch) => batch.map((title) => title.copies.length))).toEqual([[3, 2], [9], [1]]);
    expect(planRegisterBatches([], 5)).toEqual([]);
  });

  it("writes a review file that imports again once corrected", () => {
    const result = parse();
    const review = buildReviewWorkbook(XLSX, result.blocked);
    const again = parseRegisterWorkbook(XLSX, XLSX.read(XLSX.write(review, { type: "array", bookType: "xlsx" }), { type: "array" }))!;
    expect(again.totalRows).toBe(result.blocked.length);
    expect(review.Sheets["Needs review"].C2.v).toBe("No accession number");
    expect(review.Sheets["Needs review"].A2.v).toBe("Base inventory");
    review.Sheets["Needs review"].D2 = { t: "n", v: 90500 };
    expect(find(parseRegisterWorkbook(XLSX, review)!, "90500").title!.book).toMatchObject({ title: "No Number", section: "Filipiniana", location: "3-C" });
  });

  it("sends only what the server accepts, at the size of the real register", () => {
    const result = parse([{ name: "S", rows: [["Accession No.", "Title", "Edition", "Author", "Publisher", "Class.", "Call No.", "Author No.", "Copyright", "Shelf No."], ...mockRegisterRows(3750)] }]);
    expect(result.titles).toHaveLength(3750);
    const batches = planRegisterBatches(result.titles);
    expect(batches).toHaveLength(19);
    for (const [index, titles] of batches.entries()) {
      expect(registerBatchSchema.safeParse({ fileName: "r.xlsx", batch: index + 1, batches: batches.length, titles }).success).toBe(true);
    }
    expect(registerBatchSchema.safeParse({ fileName: "r.xlsx", batch: 1, batches: 1, titles: [] }).success).toBe(false);
    expect(registerBatchSchema.safeParse({ fileName: "r.xlsx", batch: 1, batches: 1, titles: result.titles.slice(0, 501) }).success).toBe(false);
  });
});
