import * as React from "react";
import { act } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanupClients, clickElement, renderClient } from "./helpers/render";
import { BookTypeSelect } from "@/components/catalog/BookTypeSelect";
import { CatalogBookDetails } from "@/components/catalog/CatalogBookDetails";
import type { AvailabilityStatus, BookDetail } from "@/components/catalog/types";

beforeAll(() => {
  // jsdom has no scrollIntoView; the Select calls it when it opens.
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
});
afterEach(() => cleanupClients());

const openOptions = async (container: HTMLElement) => {
  const trigger = container.querySelector('button[role="combobox"][aria-label="Book type"]') as HTMLElement;
  await act(async () => {
    trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  return Array.from(document.body.querySelectorAll('[role="option"]')) as HTMLElement[];
};

describe("BookTypeSelect", () => {
  it("shows the borrowing period for each type and reports the librarian's choice", async () => {
    const onChange = vi.fn();
    const { container } = await renderClient(<BookTypeSelect isFiction={false} onChange={onChange} />);
    expect(container).toHaveTextContent("Non-fiction (3 days)");

    const options = await openOptions(container);
    expect(options.map((o) => o.textContent)).toEqual(["Non-fiction (3 days)", "Fiction (5 days)"]);
    await clickElement(options.find((o) => o.textContent === "Fiction (5 days)"));
    expect(onChange).toHaveBeenLastCalledWith(true);
  });

  it("shows Fiction when the title is marked fiction", async () => {
    const { container } = await renderClient(<BookTypeSelect isFiction onChange={vi.fn()} />);
    expect(container).toHaveTextContent("Fiction (5 days)");
  });
});

describe("CatalogBookDetails borrowing period", () => {
  const base: BookDetail = {
    id: "b1", title: "Noli Me Tangere", author: "Jose Rizal", isbn: null, cover_url: null,
    section: null, location: null, available_copies: 1, total_copies: 1, categories: null, tags: [],
  };
  const avail: AvailabilityStatus = {
    nextAvailableDate: null, hasReservation: false, isReady: false,
    queuePosition: null, holdExpiresAt: null, reservationId: null,
  };

  it("tells students how long they can keep the book", async () => {
    const fiction = await renderClient(<CatalogBookDetails book={{ ...base, is_fiction: true }} availability={avail} isAvailabilityLoading={false} />);
    expect(fiction.container).toHaveTextContent("Borrowing periodFiction (5 days)");
    cleanupClients();
    const other = await renderClient(<CatalogBookDetails book={base} availability={avail} isAvailabilityLoading={false} />);
    expect(other.container).toHaveTextContent("Borrowing periodNon-fiction (3 days)");
  });

  it("puts the reserve button with the availability it depends on, and says what is not recorded", async () => {
    const { container } = await renderClient(<CatalogBookDetails book={base} availability={avail} isAvailabilityLoading={false} fullPage actions={<button>Reserve</button>} />);
    const overview = container.querySelector("section")!;
    expect(overview).toHaveTextContent("Noli Me Tangere");
    expect(overview).toContainElement(container.querySelector("button") as HTMLElement);
    expect(container).toHaveTextContent("ISBNNot recorded");
    expect(container).toHaveTextContent("Call numberNot recorded");
    expect(container).not.toHaveTextContent("N/A");
  });
});
