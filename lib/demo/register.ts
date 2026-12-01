/**
 * A made-up accession register in the same shape as the library's real one, for tests and rehearsals.
 * No row here is a real holding.
 */
type Row = (string | number)[];
const SUBJECTS = [
  ["Network Basics", "Ref", 4.6], ["Filipino Essays", "Fil", 370.1], ["Harbor Stories", "Fic", ""], ["Cost Accounting", "Non-Fil", 657.42],
  ["Campus Nursing", "Ref", 610.73], ["World Maps", "Ref", 912], ["College Algebra", "FIL", 512], ["Hotel Service", "Non-Fil", 647.94],
] as const;

/** Rows 1 to n are clean: `copies` copies per title, numbers running from `first`. */
export function mockRegisterRows(titles: number, copies = 2, first = 1): Row[] {
  const rows: Row[] = [];
  for (let t = 0; t < titles; t++) {
    const [subject, section, call] = SUBJECTS[t % SUBJECTS.length];
    for (let c = 0; c < copies; c++) {
      rows.push([first + rows.length, `${subject} ${t + 1}`, t % 5 ? "" : "2nd Edition", `Sample, Writer ${t % 40}`, "Mock Press", section, call, `S${t % 90}m`, 1980 + (t % 40), `${(t % 30) + 1}-${"abcde"[t % 5]}`]);
    }
  }
  return rows;
}

export const MOCK_MAIN_HEADERS = ["Accesion No.", "Book Title", "Edition", "Author", "PUBLISHER", "Class.", "Call No.", "Author No.", "Copyright", "Shelf No."];
export const MOCK_NEW_HEADERS = ["Accesion No.", "Book Title", "Author", "Publisher", "Class.", "Call No.", "Author No.", "Copyright"];

/** One of each problem the import has to handle. Accession numbers start at 90001. */
export const MOCK_PROBLEM_ROWS: Row[] = [
  // Same title, three spellings and one different shelf and class.
  [90001, "Sea Charts", "Vol. 1", "Cruz, Ana", "Mock Press", "Ref", "31", "C11", 1994, "ii-b"],
  [90002, "Sea  Charts", "Vol 1", "Cruz, Ana", "Mock Press", "REF ", "031", "C11", 1994, "II-B"],
  ["90002a", "Sea Charts", "Vol.1", "Cruz, Ana", "Mock Press Inc.", "Fil", "031", "C11", 1994, "v-a"],
  [90004, "Sea Charts", "Vol 2", "Cruz, Ana", "Mock Press", "Ref", "031", "C11", 1994, ""],
  // Flagged, still importable.
  [90005, "Unsigned Pamphlet", "", "", "Mock Press", "Fil", 4.22, "U1", "n.d.", "1-a"],
  [90006, "Typo Year", "", "Reyes, Bo", "Mock Press", "Fil", 100, "R1", 15441, "1-a"],
  [90007, "School Year Book", "", "Reyes, Bo", "Mock Press", "TR- Non- Fil", "FIL 2", "R1", "1998-99", "1-a"],
  [90008, "Unknown Class", "", "Reyes, Bo", "Mock Press", "Zzz", 200, "R1", 2001, "1-a"],
  [90009, "Shifted Row", "Santos, Lea", "Mock Press", "Fil", 658, "S1", "", 2002, ""],
  [90010, "Blank Shelf", "", "Diaz, Mia", "Mock Press", "Fil", 300, "D1", 2003, "3-c"],
  [90011, "Blank Shelf", "", "Diaz, Mia", "Mock Press", "Fil", 300, "D1", 2003, ""],
  // Blocked.
  ["", "No Number", "", "Diaz, Mia", "Mock Press", "Fil", 300, "D1", 2003, "3-c"],
  [90013, "Repeated Number", "", "Diaz, Mia", "Mock Press", "Fil", 300, "D1", 2003, "3-c"],
  [90013, "Repeated Number Again", "", "Diaz, Mia", "Mock Press", "Fil", 300, "D1", 2003, "3-c"],
  [90015, "", "", "Diaz, Mia", "Mock Press", "Fil", 300, "D1", 2003, "3-c"],
  [90016, "Found", "", "", "", "", "", "", "", ""],
  ["90 017", "Space In Number", "", "Diaz, Mia", "Mock Press", "Fil", 300, "D1", 2003, "3-c"],
  ["ACC-000001", "Automatic Number", "", "Diaz, Mia", "Mock Press", "Fil", 300, "D1", 2003, "3-c"],
];

/** Two register sheets and one unrelated sheet, laid out like the real file. */
export function mockRegisterSheets(titles = 12): { name: string; rows: Row[] }[] {
  return [
    { name: "Base inventory", rows: [["Sample College Library"], ["BOOK INVENTORY"], ["Made-up data"], [], MOCK_MAIN_HEADERS, ...mockRegisterRows(titles), [], ...MOCK_PROBLEM_ROWS] },
    { name: "New titles", rows: [["Sample College Library BOOK INVENTORY"], MOCK_NEW_HEADERS,
      [95001, "Events  Planning\nGuide", "Lim, Jo", "Mock Press", "SHS-Fil", 4.22, "L1", 2016], [95002, "Events Planning Guide", "Lim, Jo", "Mock Press", "SHS-Fil", 4.22, "L1", 2016]] },
    { name: "Notes", rows: [["Anything else"], ["not a register"]] },
  ];
}
