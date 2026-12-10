import { describe, expect, it } from "vitest";
import { BookSchema, BookUpdateSchema } from "@/lib/validations/catalog";
import { FICTION_BORROW_DAYS, NONFICTION_BORROW_DAYS, bookTypeLabel, borrowDaysFor } from "@/lib/borrow-period";

describe("fiction and non-fiction borrowing periods", () => {
  it("are fixed at 5 and 3 days", () => {
    expect(FICTION_BORROW_DAYS).toBe(5);
    expect(NONFICTION_BORROW_DAYS).toBe(3);
    expect(borrowDaysFor(true)).toBe(5);
    expect(borrowDaysFor(false)).toBe(3);
  });

  it("treats an unmarked title as non-fiction", () => {
    expect(borrowDaysFor(null)).toBe(3);
    expect(borrowDaysFor(undefined)).toBe(3);
    expect(bookTypeLabel(undefined)).toBe("Non-fiction (3 days)");
    expect(bookTypeLabel(true)).toBe("Fiction (5 days)");
  });

  it("new titles default to non-fiction; edits leave the mark alone unless given", () => {
    expect(BookSchema.parse({ title: "T", author: "A" }).is_fiction).toBe(false);
    expect(BookSchema.parse({ title: "T", author: "A", is_fiction: true }).is_fiction).toBe(true);
    expect(BookUpdateSchema.parse({ title: "T" })).not.toHaveProperty("is_fiction");
    expect(BookUpdateSchema.parse({ is_fiction: false })).toEqual({ is_fiction: false });
    expect(BookSchema.safeParse({ title: "T", author: "A", is_fiction: "fiction" }).success).toBe(false);
  });
});
