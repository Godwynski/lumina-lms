import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createMockSupabaseClient } from "./mocks/supabase";
import { cleanupClients, clickElement, renderClient, submitForm, typeIntoInput } from "./helpers/render";
import { ReportBuilder } from "@/app/(authenticated)/analytics/reports/ReportBuilder";
import { createReportSection } from "@/lib/report-builder";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("next/server", () => ({ after: (callback: () => unknown) => callback() }));

const range = { from: "2026-11-01", to: "2026-11-30" };
const print = vi.fn();
let db: ReturnType<typeof createMockSupabaseClient>;

function findButtonByText(container: HTMLElement, label: string) {
  return [...container.querySelectorAll("button")].find(button => button.textContent?.trim() === label);
}

async function choose(container: HTMLElement, label: string, value: string) {
  const select = [...container.querySelectorAll("select")].find(field => field.labels?.[0]?.firstChild?.textContent?.trim() === label);
  if (!select) throw new Error(`Missing select: ${label}`);
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

async function openDepartments(container: HTMLElement) {
  Element.prototype.scrollIntoView ??= () => {}; // jsdom has none; the picker calls it when it opens
  const picker = container.querySelector('button[role="combobox"][aria-label="Department"]')!;
  await act(async () => { picker.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  const options = [...document.querySelectorAll('[role="option"]')];
  return { picker, names: options.map(option => option.textContent), pick: (name: string) => clickElement(options.find(option => option.textContent === name)) };
}

async function openTemplate(container: HTMLElement, name: string) {
  await clickElement(container.querySelector(`button[data-report-template="${name}"]`));
}

async function startCustom(container: HTMLElement) {
  await clickElement(findButtonByText(container, "Create a custom report"));
  expect(container.querySelector("#report-preview")).toBeNull();
  await clickElement(findButtonByText(container, "Create report"));
}

async function addInventory(container: HTMLElement, metric = "titles") {
  await clickElement(findButtonByText(container, "Add section"));
  const form = container.querySelector<HTMLElement>('[aria-label="New section"]')!;
  await choose(form, "Data source", "inventory");
  await choose(form, "What to show", metric);
  await clickElement(findButtonByText(form, "Add to report"));
}

async function refreshPreview() {
  await act(async () => { await vi.advanceTimersByTimeAsync(350); });
}

beforeEach(() => {
  vi.useFakeTimers();
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  print.mockReset();
  vi.stubGlobal("print", print);
  db = createMockSupabaseClient();
  db.auth.getUser.mockResolvedValue({ data: { user: { id: "staff" } } });
  db.setTableResponse("profiles", { id: "staff", role: "librarian", status: "ACTIVE" });
  db.setTableResponse("attendance", [{ id: "1", check_in_at: "2026-11-01T02:00:00Z", check_out_at: null }]);
  db.setTableResponse("books", [{ id: "1", title: "Botany", is_active: true, total_copies: 4 }]);
  vi.mocked(createClient).mockResolvedValue(db.client as never);
  vi.mocked(createAdminClient).mockReturnValue(createMockSupabaseClient().client as never);
});

afterEach(() => {
  cleanupClients();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Analytics Report Builder", () => {
  it("shows actions on every section and applies them to that row without selecting it first", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await clickElement(container.querySelector('[data-report-preset="attendance"]'));
    const recordButton = container.querySelector('[data-preview-section="attendance-records"]')!;
    const recordRow = recordButton.closest("li")!;
    const moveUp = recordRow?.querySelector('[aria-label="Move Attendance records up"]');
    const moveDown = recordRow?.querySelector('[aria-label="Move Attendance records down"]');
    expect(recordButton).toHaveAttribute("aria-pressed", "false");
    expect(moveUp).toBeVisible();
    expect(moveDown).toBeDisabled();
    await clickElement(moveUp);
    expect(container.querySelector("[data-preview-section]")).toBe(recordButton);
    expect(moveUp).toBeDisabled();
    expect(container.querySelector('[data-preview-section="initial"]')).toHaveAttribute("aria-pressed", "true");

    await clickElement(recordRow.querySelector('[aria-label="Remove Attendance records"]'));
    expect(recordButton).not.toBeInTheDocument();
    expect(container.querySelector('[data-preview-section="initial"]')).toHaveAttribute("aria-pressed", "true");
    await clickElement(findButtonByText(container, "Undo removal"));
    const restored = container.querySelector('[data-preview-section="attendance-records"]')!;
    expect(container.querySelector("[data-preview-section]")).toBe(restored);
    expect(restored).toHaveAttribute("aria-pressed", "false");
    await clickElement(restored.closest("li")?.querySelector('[aria-label="Duplicate Attendance records"]'));
    await refreshPreview();
    expect(container.querySelector('[data-preview-section][aria-pressed="true"]')).toHaveTextContent("Attendance records copy");
    expect(container.querySelector("#section-preview h4")).toHaveTextContent("Attendance records copy");
  });

  it("keeps shared dates reachable and validates them beside the controls in a mixed report", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["attendance", "inventory"]} accountId="staff" initialDates={range} />);
    await clickElement(container.querySelector('[data-report-preset="attendance"]'));
    await clickElement(findButtonByText(container, "Add section"));
    const picker = container.querySelector<HTMLElement>('[aria-label="New section"]')!;
    expect(container.querySelectorAll("[data-preview-section]")).toHaveLength(2);
    await choose(picker, "Data source", "inventory");
    await choose(picker, "What to show", "records");
    await clickElement(findButtonByText(picker, "Add to report"));
    await refreshPreview();
    expect(container.querySelector('table[aria-label="Book list"]')).toHaveTextContent("Botany");
    const settings = container.querySelector('[aria-label="Report scope"]');
    const from = settings?.querySelector<HTMLInputElement>('input[type="date"]');
    expect(from).toBeVisible();
    await typeIntoInput(from, "2026-12-01");
    expect(settings?.querySelector('[role="alert"]')).toHaveTextContent("Start date must be on or before end date");
    expect(findButtonByText(container, "Download Excel")).toBeDisabled();
    await typeIntoInput(from, range.from);
    await refreshPreview();
    expect(settings?.querySelector('[role="alert"]')).toBeNull();
    const download = findButtonByText(container, "Download Excel");
    expect(download).toBeEnabled();
    // The button is never narrower than its label; the bar wraps instead.
    expect(download).toHaveClass("min-w-fit", "touch:min-w-fit");
    expect(download?.parentElement).toHaveClass("flex-wrap");
  });

  it("switches a chart to a table, adds and reorders a catalog section, and prints the full report", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["attendance", "inventory"]} accountId="staff" initialDates={range} />);
    expect(container.querySelector("h1")).toBeNull();
    await startCustom(container);
    const editor = container.querySelector("#report-settings");
    expect(editor).toHaveAttribute("open");
    expect(container.querySelector("#report-preview h2")).toHaveFocus();
    expect(editor?.querySelector("summary")).toHaveTextContent("Edit Check-ins");
    expect(container.querySelector("[data-report-options]")).not.toHaveAttribute("open");
    // Custom reports open on Settings so phones show the editor first.
    expect(container.querySelector('[data-report-pane="setup"]')).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector('[data-pane="preview"]')).toHaveClass("max-xl:hidden");
    expect(container.querySelector('[data-pane="setup"]')).not.toHaveClass("max-xl:hidden");
    await refreshPreview();
    expect(container.querySelector('svg[role="img"]')).not.toBeNull();
    await choose(container, "Show as", "table");
    await refreshPreview();
    expect(container.querySelector("table")?.textContent).toContain("2026-11");
    await addInventory(container, "records");
    const filterSettings = editor?.querySelector("details[data-section-filters]");
    expect(filterSettings).not.toHaveAttribute("open");
    await clickElement(filterSettings?.querySelector("summary"));
    expect(filterSettings?.querySelector('input[type="search"]')).toBeVisible();
    const columnSettings = editor?.querySelector("details[data-column-settings]");
    expect(columnSettings?.querySelector("fieldset")).toHaveClass("min-w-0", "grid-cols-1");
    expect(columnSettings).not.toHaveAttribute("open");
    await clickElement(columnSettings?.querySelector("summary"));
    const isbn = [...(columnSettings?.querySelectorAll("label") ?? [])].find(label => label.textContent === "ISBN");
    await clickElement(isbn?.querySelector("input"));
    await refreshPreview();
    expect(container.querySelector('table[aria-label="Book list"]')).toHaveTextContent("ISBN");
    const moveIsbn = container.querySelector('button[aria-label="Move ISBN earlier"]');
    // With very large text the arrows drop under the column name instead of covering it.
    expect(moveIsbn?.parentElement).toHaveClass("ml-auto");
    expect(moveIsbn?.parentElement?.parentElement).toHaveClass("max-[14rem]:flex-wrap");
    expect(isbn).toHaveClass("max-[14rem]:min-w-fit");
    await clickElement(moveIsbn);
    await refreshPreview();
    expect([...container.querySelectorAll('table[aria-label="Book list"] th')].slice(-2).map(cell => cell.textContent))
      .toEqual(["ISBN", "Available copies"]);
    expect(container.textContent).toContain("Botany");
    expect(container.textContent).toContain("Stock as of");
    const moveBookList = container.querySelector('[aria-label="Move Book list up"]');
    expect(moveBookList).toBeVisible();
    await clickElement(moveBookList);
    await refreshPreview();
    expect(container.querySelectorAll('[aria-label="Report sections"]')).toHaveLength(1);
    const previewButtons = [...container.querySelectorAll("[data-preview-section]")];
    expect(previewButtons).toHaveLength(2);
    expect(previewButtons[0]).toHaveTextContent("Book list");
    expect(previewButtons[1]).toHaveTextContent("Check-ins");
    expect([...container.querySelectorAll("#section-preview h4")].map(node => node.textContent)).toEqual(["Book list"]);
    await clickElement(previewButtons[1]);
    expect(editor?.querySelector("summary")).toHaveTextContent("Edit Check-ins");
    expect(container.querySelector("#report-preview table")).toHaveTextContent("2026-11");
    print.mockImplementation(() => {
      expect(document.querySelector("#report-print")?.textContent).toContain("Botany");
      expect(document.querySelector("#report-print")).toHaveTextContent("Check-ins by month");
    });
    await clickElement(container.querySelector('[data-export-format="pdf"]'));
    await clickElement(findButtonByText(container, "Print / Save PDF"));
    expect(print).toHaveBeenCalledOnce();
  });

  it("exposes only allowed datasets and restores a template for the same account", async () => {
    const { container, unmount } = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await startCustom(container);
    expect([...container.querySelectorAll("select")].find(select => select.value === "attendance")?.options).toHaveLength(1);
    await choose(container, "What to show", "visitors");
    await clickElement(container.querySelector("[data-report-options] > summary"));
    await clickElement(findButtonByText(container, "Save template"));
    unmount();
    const second = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await openTemplate(second.container, "Library activity report");
    await refreshPreview();
    expect(second.container.querySelector("#report-preview")?.textContent).toContain("Distinct visitors by month");
  });

  it("renames sections and supports undo while enforcing the section limit", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await startCustom(container);
    const activeAction = (action: string) => container.querySelector('[data-preview-section][aria-pressed="true"]')
      ?.closest("li")?.querySelector(`[aria-label^="${action} "]`);
    expect(activeAction("Remove")).toBeDisabled();
    const sectionName = container.querySelector<HTMLInputElement>('#report-settings input[placeholder="Check-ins"]');
    await typeIntoInput(sectionName, "Monthly totals");
    await refreshPreview();
    expect(container.querySelector("#section-preview h4")).toHaveTextContent("Monthly totals");
    await clickElement(activeAction("Duplicate"));
    expect(container.querySelector('[data-preview-section][aria-pressed="true"]')).toHaveTextContent("Monthly totals copy");
    await clickElement(activeAction("Remove"));
    expect(container.querySelectorAll("[data-preview-section]")).toHaveLength(1);
    await clickElement(findButtonByText(container, "Undo removal"));
    expect(container.querySelector('[data-preview-section][aria-pressed="true"]')).toHaveTextContent("Monthly totals copy");
    for (let index = 2; index < 8; index++) await clickElement(activeAction("Duplicate"));
    expect(container.querySelectorAll("[data-preview-section]")).toHaveLength(8);
    expect(findButtonByText(container, "Add section")).toBeDisabled();
    expect(activeAction("Duplicate")).toBeDisabled();
  });

  it("reopens a rolling template with current Manila dates and preserves the section override", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await startCustom(container);
    await clickElement(container.querySelector("[data-section-filters] > summary"));
    await clickElement(container.querySelector('[data-section-filters] input[type="checkbox"]'));
    await clickElement(container.querySelector("[data-report-options] > summary"));
    await clickElement(container.querySelector('[data-report-options] input[type="checkbox"]'));
    await clickElement(findButtonByText(container, "Save template"));
    expect(container.querySelector("[data-report-options] [role=status]")).toHaveTextContent("Template saved in this browser.");
    vi.setSystemTime(new Date("2026-12-16T18:00:00Z"));
    await clickElement(findButtonByText(container, "Change report"));
    await openTemplate(container, "Library activity report");
    await refreshPreview();
    const scope = container.querySelector('[aria-label="Report scope"]');
    expect([...scope!.querySelectorAll<HTMLInputElement>('input[type="date"]')].map(field => field.value))
      .toEqual(["2026-11-18", "2026-12-17"]);
    expect(container.querySelector("#section-preview")).toHaveTextContent("2026-11-01 to 2026-11-30");
  });

  it("previews and enables CSV for the selected section even if another dataset fails", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["attendance", "inventory"]} accountId="staff" initialDates={range} />);
    db.setTableResponse("books", null, { message: "Busy" });
    await startCustom(container);
    await addInventory(container);
    await refreshPreview();
    expect(container.querySelector("#report-preview")).toHaveTextContent("Could not load Books & Inventory");
    await clickElement(container.querySelector('[aria-label="Report sections"] button[aria-pressed="false"]'));
    await clickElement(container.querySelector('[data-export-format="csv"]'));
    await refreshPreview();
    expect(container.querySelector("#section-preview svg[role=img]")).toBeInTheDocument();
    await clickElement(container.querySelector("#section-preview details[data-chart-data] > summary"));
    expect(container.querySelector("#section-preview table")).toHaveTextContent("2026-11");
    expect(findButtonByText(container, "Download CSV")).toBeEnabled();
  });

  it("renames legacy templates without changing the report title and removes only the selected template after confirmation", async () => {
    localStorage.setItem("lumina-report-templates:staff", JSON.stringify([
      { ...range, title: "Monthly activity", sections: [createReportSection("attendance", "monthly")] },
      { ...range, title: "Weekly activity", sections: [createReportSection("attendance", "weekly")] },
    ]));
    const { container, unmount } = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await openTemplate(container, "Monthly activity");
    await clickElement(container.querySelector("#report-settings > summary"));
    await clickElement(container.querySelector("[data-report-options] > summary"));
    await clickElement(findButtonByText(container, "Rename"));
    const name = container.querySelector<HTMLInputElement>('[data-report-options] input[type="text"], [data-report-options] input:not([type])');
    await typeIntoInput(name, "  WEEKLY ACTIVITY  ");
    await submitForm(name?.form);
    expect(container.querySelector('[role="alert"]')).toHaveTextContent("already uses that name");
    await typeIntoInput(name, "Library monthly");
    await submitForm(name?.form);
    expect(container.querySelector("h2")).toHaveTextContent("Monthly activity");
    expect(localStorage.getItem("lumina-report-templates:staff")).toContain("Library monthly");
    expect(localStorage.getItem("lumina-report-templates:staff")).not.toContain('"name":"Monthly activity"');
    expect([...container.querySelectorAll("input")].find(input => input.value === "Monthly activity")).toBeInTheDocument();
    unmount();

    const reload = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await openTemplate(reload.container, "Library monthly");
    await clickElement(reload.container.querySelector("#report-settings > summary"));
    await clickElement(reload.container.querySelector("[data-report-options] > summary"));
    await clickElement(findButtonByText(reload.container, "Remove"));
    await clickElement(findButtonByText(reload.container, "Cancel"));
    expect(localStorage.getItem("lumina-report-templates:staff")).toContain("Library monthly");
    await clickElement(findButtonByText(reload.container, "Remove"));
    await clickElement(findButtonByText(reload.container, "Remove template"));
    expect([...reload.container.querySelectorAll("input")].find(input => input.value === "Monthly activity")).toBeInTheDocument();
    await clickElement(findButtonByText(reload.container, "Change report"));
    expect(reload.container.querySelector('button[data-report-template="Library monthly"]')).toBeNull();
    expect(reload.container.querySelector('button[data-report-template="Weekly activity"]')).toBeInTheDocument();
    reload.unmount();

    const afterRemoval = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    expect(afterRemoval.container.querySelector('button[data-report-template="Library monthly"]')).toBeNull();
    expect(afterRemoval.container.querySelector('button[data-report-template="Weekly activity"]')).toBeInTheDocument();
    afterRemoval.unmount();

    const otherAccount = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="other" initialDates={range} />);
    expect(otherAccount.container.querySelector('button[data-report-template="Weekly activity"]')).toBeNull();
  });
});

describe("Report Builder keyboard focus", () => {
  async function press(container: HTMLElement, label: string) {
    const button = findButtonByText(container, label)!;
    button.focus();
    await clickElement(button);
  }

  it("types a new template name straight away and never loses the keyboard's place", async () => {
    localStorage.setItem("lumina-report-templates:staff", JSON.stringify([
      { ...range, title: "Monthly activity", sections: [createReportSection("attendance", "monthly")] },
    ]));
    const { container } = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await openTemplate(container, "Monthly activity");

    await press(container, "Rename");
    const name = document.activeElement as HTMLInputElement;
    expect(name.labels?.[0]).toHaveTextContent("Template name");
    await typeIntoInput(name, "Library monthly");
    await submitForm(name.form);
    expect(localStorage.getItem("lumina-report-templates:staff")).toContain("Library monthly");
    expect(document.activeElement).toBe(findButtonByText(container, "Update template"));

    await press(container, "Remove");
    expect(document.activeElement).toHaveTextContent("Remove “Library monthly” from saved templates?");
    await press(container, "Cancel");
    expect(document.activeElement).toBe(findButtonByText(container, "Update template"));

    await press(container, "Remove");
    await press(container, "Remove template");
    expect(document.activeElement).toBe(findButtonByText(container, "Save template"));
  });

  it("returns from a new section to the section list, even when the report is now full", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await press(container, "Create a custom report");
    expect(document.activeElement).toHaveTextContent("What should the first section show?");
    await press(container, "Cancel");
    expect(document.activeElement).toBe(findButtonByText(container, "Create a custom report"));

    await startCustom(container);
    await press(container, "Add section");
    expect(document.activeElement).toHaveTextContent("Add a section");
    await press(container, "Cancel");
    expect(document.activeElement?.tagName).toBe("H3");
    expect(document.activeElement).toHaveTextContent("Sections");

    for (let count = 1; count < 8; count++) {
      await press(container, "Add section");
      await press(container, "Add to report");
    }
    expect(findButtonByText(container, "Add section")).toBeDisabled();
    expect(document.activeElement).toHaveTextContent("Sections");
  });
});

describe("Report starters", () => {
  it("shows only the chooser first, then one main download action and returns to the chooser", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["attendance", "inventory"]} accountId="staff" initialDates={range} />);
    await refreshPreview();
    expect(container.querySelector("#report-preview")).toBeNull();
    expect(findButtonByText(container, "Download Excel")).toBeUndefined();
    expect(db.auth.getUser).not.toHaveBeenCalled();

    await clickElement(container.querySelector('button[data-report-preset="stock"]'));
    expect(container.querySelector('[aria-label="Start a report"]')).toBeNull();
    expect(container.querySelector("#report-preview h2")).toHaveFocus();
    await refreshPreview();
    expect(findButtonByText(container, "Download Excel")).toBeEnabled();
    expect(container.querySelector('[data-export-format="excel"]')).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector('[data-export-format="pdf"]')).toBeVisible();
    expect(container.querySelector('[data-export-format="csv"]')).toHaveAttribute("aria-pressed", "false");
    expect(findButtonByText(container, "Add section")).toBeVisible();
    expect(container.querySelector("#report-preview #report-settings > summary")).toBeVisible();

    const preview = container.querySelector<HTMLElement>("#report-preview")!;
    expect(preview.parentElement).toHaveClass("max-w-7xl");
    const changeReport = findButtonByText(preview, "Change report");
    expect(changeReport).toBeEnabled();
    expect(changeReport?.querySelector("svg")).toBeNull();
    await clickElement(changeReport);
    expect(container.querySelector("#report-preview")).toBeNull();
    expect(container.querySelector('[aria-label="Start a report"] h2')).toHaveFocus();
    await clickElement(findButtonByText(container, "Resume current report"));
    expect(container.querySelector("table")).toHaveTextContent("Botany");
  });
  it("loads books and student totals together, refreshes the shared department filter, and offers Excel first", async () => {
    vi.setSystemTime(new Date("2026-12-01T04:00:00Z"));
    db.setTableResponse("borrowing_records", [{
      id: "one", user_id: "student", due_date: "2026-10-05T04:00:00Z", returned_at: null,
      profiles: { role: "patron", patron_type: "student", full_name: "Example Student", student_id: "S1", department: "BSIT" },
      book_copies: { books: { title: "Practical Botany" } },
    }, {
      id: "two", user_id: "other", due_date: "2026-10-07T04:00:00Z", returned_at: null,
      profiles: { role: "patron", patron_type: "student", full_name: "Second Student", student_id: "S2", department: "BSCS" },
      book_copies: { books: { title: "Computing Fundamentals" } },
    }]);
    const { container } = await renderClient(<ReportBuilder datasets={["attendance", "borrowing", "inventory"]} accountId="staff" initialDates={range} />);
    const starters = container.querySelector('[aria-label="Start a report"]')!;
    await clickElement(starters.querySelector('button[data-report-preset="overdue"]'));
    const download = findButtonByText(container, "Download Excel");
    expect(download).toBeDisabled();
    await refreshPreview();
    expect(container.querySelector("#report-preview")).toHaveTextContent("Practical Botany");
    const overdueTable = container.querySelector<HTMLTableElement>('table[aria-label="Overdue books"]')!;
    const dueIndex = [...overdueTable.rows[0].cells].findIndex(cell => cell.textContent === "Due");
    expect(overdueTable.rows[1].cells[dueIndex]).toHaveTextContent("2026-10-05 12:00");
    expect(overdueTable.rows[1].cells[dueIndex]).toHaveClass("whitespace-nowrap");
    expect(container.querySelector("#report-preview")).toHaveTextContent("Swipe sideways to see all columns.");
    expect(container.querySelector("#report-preview")).toHaveTextContent("Students and totals");
    expect(container.querySelector('table[aria-label="Students and totals"]')).toBeNull();
    expect(container.textContent).toContain("Excel includes 2 sections");
    expect(download).toBeEnabled();
    const departments = await openDepartments(container);
    expect(departments.picker).toHaveTextContent("All departments");
    expect(departments.picker).toHaveClass("whitespace-normal"); // a long program name wraps
    await departments.pick("BSCS");
    expect(departments.picker).toHaveTextContent("BSCS");
    expect(download).toBeDisabled();
    await refreshPreview();
    expect(container.querySelector("#report-preview")).not.toHaveTextContent("Practical Botany");
    expect(container.querySelector("#report-preview")).toHaveTextContent("Computing Fundamentals");
    const again = await openDepartments(container);
    expect(again.names[0]).toBe("All departments");
    expect(again.names).toEqual(expect.arrayContaining(["BSIT", "BSCS"]));
    await again.pick("BSCS");
    await clickElement(container.querySelector('[data-preview-section="students"]'));
    expect(container.querySelector('table[aria-label="Students and totals"]')).toHaveTextContent("Second Student");
    expect(container.querySelector('table[aria-label="Overdue books"]')).toBeNull();
    const scope = container.querySelector('[aria-label="Report scope"]');
    expect(scope?.textContent).toContain("Students only");
    const search = scope?.querySelector<HTMLInputElement>('input[type="search"]');
    await typeIntoInput(search, "No such title");
    await refreshPreview();
    expect(container.querySelector("#report-preview")).toHaveTextContent("No rows match these filters.");
    await clickElement(container.querySelector('[data-preview-section="initial"]'));
    expect(container.querySelector("#report-preview")).toHaveTextContent("No rows match these filters.");
    await clickElement(findButtonByText(container, "Clear overdue search"));
    await refreshPreview();
    expect(container.querySelector('table[aria-label="Overdue books"]')).toHaveTextContent("Computing Fundamentals");
    await typeIntoInput(container.querySelector<HTMLInputElement>('input[type="date"]'), "2026-09-01");
    await refreshPreview();
    expect(container.querySelector("#report-preview")).toHaveTextContent("No rows match these filters.");
  });

  it("shows attendance charts and records together and allows either section to be selected for CSV", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await clickElement(container.querySelector('button[data-report-preset="attendance"]'));
    await refreshPreview();
    expect(container.querySelector("#report-preview svg[role=img]")).toBeInTheDocument();
    expect(container.querySelector('table[aria-label="Attendance records"]')).toBeNull();
    await clickElement(container.querySelector("#report-preview details[data-chart-data] > summary"));
    const dataRegion = container.querySelector('[aria-label="Check-ins by day table"]');
    expect(dataRegion).toBeVisible();
    expect(dataRegion).toHaveAttribute("tabindex", "0");
    await clickElement(container.querySelector('[data-preview-section="attendance-records"]'));
    expect(container.querySelector('table[aria-label="Attendance records"]')).toBeInTheDocument();
    const calls = db.from.mock.calls.length;
    await clickElement(container.querySelector('[data-export-format="csv"]'));
    expect(findButtonByText(container, "Download CSV")).toBeEnabled();
    expect(container.querySelector('select')).not.toHaveAccessibleName("Section to export");
    await refreshPreview();
    expect(container.querySelector("#report-preview")).toHaveTextContent("CSV includes Attendance records only");
    expect(container.querySelector("#report-preview svg[role=img]")).toBeNull();
    expect(findButtonByText(container, "Download CSV")).toBeEnabled();
    await clickElement(container.querySelector('[data-preview-section="initial"]'));
    await refreshPreview();
    expect(container.querySelector("#report-preview")).toHaveTextContent("CSV includes Check-ins only");
    expect(container.querySelector("#section-preview svg[role=img]")).toBeInTheDocument();
    expect(db.from.mock.calls).toHaveLength(calls);
  });

  it("offers only presets backed by the account's available datasets", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    const starters = container.querySelector('[aria-label="Start a report"]')!;
    expect(starters.querySelector('button[data-report-preset="attendance"]')).toBeInTheDocument();
    expect(starters.querySelector('button[data-report-preset="overdue"]')).toBeNull();
  });
});

describe("Accession register report", () => {
  it("opens from its preset, and a copies section offers only its own groups and no dates", async () => {
    const admin = createMockSupabaseClient();
    vi.mocked(createAdminClient).mockReturnValue(admin.client as never);
    admin.setTableResponse("book_copies", [{ id: "1", accession_number: "4622", accession_sort: 4622, status: "AVAILABLE", books: { title: "Botany", section: "Reference" } }]);
    const { container } = await renderClient(<ReportBuilder datasets={["attendance", "copies"]} accountId="staff" initialDates={range} />);
    await clickElement(container.querySelector('[data-report-preset="register"]'));
    await refreshPreview();
    const preview = container.querySelector("#section-preview")!;
    for (const text of ["Accession number", "4622", "Botany", "Reference"]) expect(preview).toHaveTextContent(text);

    await choose(container, "What to show", "copies");
    const options = (label: string) => [...[...container.querySelectorAll("select")].find(field => field.labels?.[0]?.firstChild?.textContent?.trim() === label)!.options].map(option => option.textContent);
    expect(options("Group by")).toEqual(["Section", "Location", "Copy status"]);
    expect(options("Show as")).toEqual(["Bar chart", "Table"]);
    expect(container).toHaveTextContent("This section shows current stock.");
    expect(container).not.toHaveTextContent("Use different dates");
    await choose(container, "Group by", "status");
    await refreshPreview();
    expect(container.querySelector("#section-preview")).toHaveTextContent("AVAILABLE");
    expect(container).toHaveTextContent("1 status");
  });
});

describe("Report workspace layout", () => {
  it("opens presets on the preview and switches panes and sections without losing edits", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await clickElement(container.querySelector('[data-report-preset="attendance"]'));
    await refreshPreview();
    const setup = container.querySelector('[data-pane="setup"]');
    const preview = container.querySelector('[data-pane="preview"]');
    expect(setup).toHaveClass("max-xl:hidden", "max-[22.4375rem]:px-3");
    expect(preview).not.toHaveClass("max-xl:hidden");
    // Settings nest inside the setup pane, so each box gives up side room on the narrowest phones.
    expect(setup?.querySelector('[aria-label="Selected section settings"]')).toHaveClass("max-[23.6875rem]:px-2");
    expect(findButtonByText(container, "Download Excel")).toHaveClass("max-[23.6875rem]:px-2");
    // A long title wraps beside "Change report"; the export bar is pinned only where the report still shows above it.
    expect(findButtonByText(container, "Change report")).toHaveClass("shrink-0");
    expect(container.querySelector('[aria-label="Report export"]')).toHaveClass("[@media(min-height:37.5rem)]:max-xl:sticky");
    await clickElement(container.querySelector('[data-report-pane="setup"]'));
    expect(setup).not.toHaveClass("max-xl:hidden");
    expect(preview).toHaveClass("max-xl:hidden");
    await typeIntoInput(setup?.querySelector<HTMLInputElement>("input"), "November visits");
    await clickElement(container.querySelector('[data-report-pane="preview"]'));
    expect(container.querySelector("#report-preview h2")).toHaveTextContent("November visits");

    const picker = container.querySelector<HTMLSelectElement>('select[aria-label="Section to preview"]')!;
    expect([...picker.options].map(option => option.text)).toEqual(["1. Check-ins", "2. Attendance records"]);
    // A long choice ends with "…" instead of a half letter.
    expect(picker).toHaveClass("text-ellipsis");
    await act(async () => {
      picker.value = "attendance-records";
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelector('table[aria-label="Attendance records"]')).toBeInTheDocument();
    expect(container.querySelector('[data-preview-section="attendance-records"]')).toHaveAttribute("aria-pressed", "true");
  });

  it("hides the section picker when the report has one section", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["inventory"]} accountId="staff" initialDates={range} />);
    await clickElement(container.querySelector('[data-report-preset="stock"]'));
    expect(container.querySelector('select[aria-label="Section to preview"]')).toBeNull();
    expect(container.querySelector('[aria-label="Quick dates"]')).toBeNull();
  });

  it("applies quick dates, marks the matching one, and unmarks it after a manual change", async () => {
    vi.setSystemTime(new Date("2026-12-02T04:00:00Z"));
    const { container } = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await clickElement(container.querySelector('[data-report-preset="attendance"]'));
    const quick = container.querySelector<HTMLElement>('[aria-label="Quick dates"]')!;
    const week = findButtonByText(quick, "Last 7 days");
    expect(quick.querySelector('[aria-pressed="true"]')).toBeNull();
    await clickElement(week);
    const inputs = [...container.querySelectorAll<HTMLInputElement>('[aria-label="Report scope"] input[type="date"]')];
    expect(inputs.map(input => input.value)).toEqual(["2026-11-26", "2026-12-02"]);
    expect(week).toHaveAttribute("aria-pressed", "true");
    await refreshPreview();
    expect(container.querySelector("#section-preview")).toHaveTextContent("2026-11-26 to 2026-12-02");
    await typeIntoInput(inputs[0], "2026-11-20");
    expect(week).toHaveAttribute("aria-pressed", "false");
  });

  it("sends people from a blocked preview back to the settings that need fixing", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await clickElement(container.querySelector('[data-report-preset="attendance"]'));
    await typeIntoInput(container.querySelector<HTMLInputElement>('[data-pane="setup"] input'), " ");
    await clickElement(findButtonByText(container, "Go to settings"));
    expect(container.querySelector('[data-report-pane="setup"]')).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector("#report-title-error")).toHaveTextContent("Enter a report title.");
  });

  it("shows a placeholder until the first preview arrives", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["inventory"]} accountId="staff" initialDates={range} />);
    await clickElement(container.querySelector('[data-report-preset="stock"]'));
    expect(container.querySelectorAll('#section-preview [data-slot="skeleton"]')).toHaveLength(2);
    expect(container.querySelector("#section-preview")).toHaveTextContent("Loading preview…");
    await refreshPreview();
    expect(container.querySelector('#section-preview [data-slot="skeleton"]')).toBeNull();
  });

  it("names the open report next to the resume action", async () => {
    const { container } = await renderClient(<ReportBuilder datasets={["inventory"]} accountId="staff" initialDates={range} />);
    expect(container.textContent).toContain("Nov 1, 2026 to Nov 30, 2026");
    expect(container.textContent).not.toContain("You have an open report");
    await clickElement(container.querySelector('[data-report-preset="stock"]'));
    await clickElement(findButtonByText(container, "Change report"));
    expect(container.textContent).toContain("You have an open report: Inventory list");
  });

  it("redraws the chart at the width it is given and keeps the print chart fixed", async () => {
    let resize: (width: number) => void = () => {};
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: (entries: { contentRect: { width: number } }[]) => void) {
        resize = width => callback([{ contentRect: { width } }]);
      }
      observe() {}
      disconnect() {}
    });
    const { container } = await renderClient(<ReportBuilder datasets={["attendance"]} accountId="staff" initialDates={range} />);
    await clickElement(container.querySelector('[data-report-preset="attendance"]'));
    await refreshPreview();
    const chart = container.querySelector("#section-preview svg[role=img]")!;
    const dateLabels = () => [...chart.querySelectorAll("text")].filter(node => node.textContent?.startsWith("2026-")).length;
    const wide = dateLabels();
    await act(async () => resize(317));
    expect(chart).toHaveAttribute("viewBox", "0 0 317 218");
    expect(dateLabels()).toBeLessThan(wide);
    await act(async () => resize(0));
    expect(chart).toHaveAttribute("viewBox", "0 0 317 218");
    print.mockImplementation(() => {
      expect(document.querySelector("#report-print svg[role=img]")).toHaveAttribute("viewBox", "0 0 590 218");
    });
    await clickElement(container.querySelector('[data-export-format="pdf"]'));
    await clickElement(findButtonByText(container, "Print / Save PDF"));
    expect(print).toHaveBeenCalledOnce();
    expect(container.querySelector('[aria-label="Report export"] [role="alert"]')).toBeNull();
  });
});

describe("Inventory report pagination", () => {
  it("requests later pages, shows the final range, and resets after filters change", async () => {
    const books = Array.from({ length: 18 }, (_, index) => ({
      id: String(index), title: `Title ${String(index + 1).padStart(2, "0")}`, is_active: true,
    }));
    db.setTableResponse("books", books);
    const { container } = await renderClient(<ReportBuilder datasets={["inventory"]} accountId="staff" initialDates={range} />);
    await clickElement(container.querySelector('[data-report-preset="stock"]'));
    await refreshPreview();
    const next = container.querySelector('button[aria-label="Next page"]');
    expect(container.querySelector('button[aria-label="Previous page"]')).toBeDisabled();
    expect(container).toHaveTextContent("1-8 of 18 rows");
    await clickElement(next);
    expect(container.querySelector("table")).toHaveTextContent("Title 09");
    expect(container.querySelector("table")).not.toHaveTextContent("Title 01");
    expect(container).toHaveTextContent("9-16 of 18 rows");
    db.setTableResponse("books", null, { message: "Unavailable" });
    await clickElement(next);
    expect(container.querySelector('[role="alert"]')).toHaveTextContent("Could not load Books & Inventory");
    expect(container).toHaveTextContent("9-16 of 18 rows");
    db.setTableResponse("books", books);
    await clickElement(next);
    expect(container).toHaveTextContent("17-18 of 18 rows");
    expect(next).toBeDisabled();
    expect(container).toHaveTextContent("The export includes all 18 matching rows for this section.");
    await clickElement(container.querySelector("#report-settings > summary"));
    await clickElement(container.querySelector("details[data-section-filters] > summary"));
    await typeIntoInput(container.querySelector<HTMLInputElement>('input[type="search"]'), "Title 01");
    await refreshPreview();
    expect(container.querySelector("table")).toHaveTextContent("Title 01");
    expect(container.querySelector('[aria-label="Pagination"]')).toBeNull();
  });
});
