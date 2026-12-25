import * as React from 'react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddBookClient } from '@/app/(authenticated)/inventory/add/AddBookClient';
import { AdminManagementContent } from '@/components/catalog/AdminManagementContent';
import type { Book, BookCopyWithReservation } from '@/lib/types';
import { cleanupClients, clickElement, pressKey, renderClient, submitForm, typeIntoInput } from './helpers/render';

const actions = vi.hoisted(() => ({
  addBookCopies: vi.fn(),
  createBook: vi.fn(),
  getBookAdminDetails: vi.fn(),
  getCategories: vi.fn(),
  recordCopyDisposition: vi.fn(),
  updateBookCopyStatus: vi.fn(),
  updateCopyAcquisition: vi.fn(),
  updateCopyDetails: vi.fn(),
  updateBook: vi.fn(),
}));

vi.mock('@/lib/actions/catalog', () => actions);
vi.mock('@/lib/actions/isbn-lookup', () => ({ fetchISBNDetails: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:image/png;base64,QR' } }));

const book: Book = { id: 'book', title: 'Chemistry', author: 'Jose Luna', total_copies: 4, available_copies: 2 };

function copy(number: number, status: BookCopyWithReservation['status'] = 'AVAILABLE'): BookCopyWithReservation {
  return {
    id: `copy-${number}`, book_id: book.id, status, reservation: null,
    qr_string: `QR-${number}`, accession_number: `ACC-${number}`, created_at: '2025-01-01T00:00:00Z',
  };
}

function input(root: ParentNode, label: string): HTMLInputElement | undefined {
  return Array.from(root.querySelectorAll('input')).find((control) =>
    control.getAttribute('aria-label') === label || Array.from(control.labels ?? []).some((item) => item.textContent === label)
  );
}

function button(root: ParentNode, label: string) {
  return Array.from(root.querySelectorAll('button')).find((control) =>
    (control.getAttribute('aria-label') ?? control.textContent?.trim()) === label
  );
}

async function changeSelect(root: ParentNode, label: string, value: string) {
  const control = Array.from(root.querySelectorAll('select')).find((select) =>
    Array.from(select.labels ?? []).some((item) => item.textContent === label)
  );
  if (!control) throw new Error(`Missing select: ${label}`);
  await act(async () => {
    control.value = value;
    control.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

async function chooseStatus(root: ParentNode, label: string, option: string) {
  await pressKey(root.querySelector(`[aria-label="${label}"]`), 'Enter');
  await clickElement(Array.from(document.querySelectorAll('[role="option"]')).find((item) => item.textContent === option));
}

function renderInventory(copies = [copy(1), copy(2)], canManage = true) {
  return renderClient(<AdminManagementContent initialBook={book} initialCopies={copies} canManage={canManage} onClose={vi.fn()} />);
}

beforeEach(() => {
  vi.resetAllMocks();
  actions.getCategories.mockResolvedValue([]);
  actions.getBookAdminDetails.mockResolvedValue({ book, copies: [copy(1), copy(2)], queue: [] });
  actions.createBook.mockResolvedValue({ success: true });
  actions.addBookCopies.mockResolvedValue({ success: true });
});

Element.prototype.scrollIntoView ??= () => {};
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};

afterEach(cleanupClients);

describe('physical copy details', () => {
  it('keeps the acquisition action in the row and names the controls in the expanded panel', async () => {
    const { container } = await renderInventory();
    const actionsButton = button(container, 'Copy actions for ACC-1');
    await clickElement(actionsButton);
    const panel = document.getElementById(actionsButton!.getAttribute('aria-controls')!)!;
    expect(panel).toBeVisible();
    expect(panel).not.toHaveTextContent('No acquisition details recorded');
    expect(panel).toHaveTextContent('Copy status');
    expect(button(panel, 'Print QR')).toBeVisible();
    expect(button(panel, 'Record sale, donation, or loss')).toBeVisible();
    const edit = button(container, 'Edit acquisition for ACC-1');
    expect(edit).toBeVisible();
    await clickElement(edit);
    expect(edit).toHaveAttribute('aria-expanded', 'true');
    expect(panel.querySelector('form')).toHaveAccessibleName('Acquisition for ACC-1');
    expect(button(panel, 'Print QR')).toBeUndefined();
    await clickElement(button(panel, 'Cancel'));
    expect(edit).toHaveAttribute('aria-expanded', 'false');
    expect(button(panel, 'Print QR')).toBeVisible();
    expect(actions.updateCopyAcquisition).not.toHaveBeenCalled();
  });

  it('opens copies first and edits a donation directly from the matching accession row', async () => {
    const donated = { ...copy(1), lifecycle: {
      acquisition_method: 'DONATED' as const, acquired_on: '2025-01-02', purchase_price: null,
      disposition_on: null, sale_amount: null, last_lost_on: null,
    } };
    const { container } = await renderInventory([donated, copy(2)]);
    const copies = container.querySelector('[role="tab"][aria-selected="true"]');
    expect(copies).toHaveTextContent('Copies & acquisition');
    expect(container).toHaveTextContent('Donated');
    expect(container).toHaveTextContent('Acquisition not recorded');
    await clickElement(button(container, 'Edit acquisition for ACC-1'));
    expect(container.querySelector('form[aria-label="Acquisition for ACC-1"]')).toBeVisible();
    expect(input(container, 'Acquisition date')).toHaveValue('2025-01-02');
    expect(input(container, 'Price per copy (₱)')).toBeUndefined();

    await typeIntoInput(input(container, 'Acquisition date'), '2099-01-01');
    await clickElement(button(container, 'Save acquisition'));
    expect(container.querySelector('[role="alert"]')).toHaveTextContent('Date cannot be in the future.');
    expect(actions.updateCopyAcquisition).not.toHaveBeenCalled();

    await typeIntoInput(input(container, 'Acquisition date'), '2025-02-03');
    actions.updateCopyAcquisition.mockResolvedValueOnce({ success: false, error: 'Could not update this copy.' });
    await clickElement(button(container, 'Save acquisition'));
    expect(container.querySelector('[role="alert"]')).toHaveTextContent('Could not update this copy.');
    expect(input(container, 'Acquisition date')).toHaveValue('2025-02-03');

    actions.updateCopyAcquisition.mockResolvedValueOnce({ success: true });
    actions.getBookAdminDetails.mockResolvedValueOnce({
      book, copies: [{ ...donated, lifecycle: { ...donated.lifecycle, acquired_on: '2025-02-03' } }, copy(2)], queue: [],
    });
    await clickElement(button(container, 'Save acquisition'));
    expect(actions.updateCopyAcquisition).toHaveBeenLastCalledWith({
      id: 'copy-1', acquisition: { method: 'DONATED', acquiredOn: '2025-02-03', purchasePrice: null },
    });
    expect(container.querySelector('[role="status"]')).toHaveTextContent('Acquisition details saved.');
    expect(container).toHaveTextContent('Feb 3, 2025');
  });

  it('says "Not recorded" for each missing acquisition detail, in the panel and in the form', async () => {
    const bought = { ...copy(1), lifecycle: {
      acquisition_method: 'PURCHASED' as const, acquired_on: null, purchase_price: null,
      disposition_on: null, sale_amount: null, last_lost_on: null,
    } };
    const { container } = await renderInventory([bought, copy(2)]);
    const toggle = button(container, 'Copy actions for ACC-1');
    await clickElement(toggle);
    const panel = document.getElementById(toggle!.getAttribute('aria-controls')!)!;
    const detail = (term: string) => Array.from(panel.querySelectorAll('dt')).find((dt) => dt.textContent === term)?.nextElementSibling?.textContent;
    expect(detail('Method')).toBe('Bought');
    expect(detail('Acquisition date')).toBe('Not recorded');
    expect(detail('Price per copy')).toBe('Not recorded');
    expect(container).not.toHaveTextContent('Unknown');
    await clickElement(button(container, 'Edit acquisition for ACC-2'));
    const method = container.querySelector('form[aria-label="Acquisition for ACC-2"] select') as HTMLSelectElement;
    expect(method.selectedOptions[0]).toHaveTextContent('Not recorded');
  });

  it('expands only one copy and saves a bought acquisition at zero pesos with inline feedback', async () => {
    const { container } = await renderInventory();
    const first = button(container, 'Copy actions for ACC-1');
    const second = button(container, 'Copy actions for ACC-2');
    expect(first).toHaveAttribute('aria-expanded', 'false');
    await clickElement(first);
    expect(container).toHaveTextContent('Acquisition not recorded');
    await clickElement(second);
    expect(first).toHaveAttribute('aria-expanded', 'false');
    expect(second).toHaveAttribute('aria-expanded', 'true');
    await clickElement(button(container, 'Edit acquisition for ACC-2'));
    expect(input(container, 'Price per copy (₱)')).toBeUndefined();
    await changeSelect(container, 'Acquisition method', 'PURCHASED');
    await typeIntoInput(input(container, 'Acquisition date'), '2025-01-02');
    await typeIntoInput(input(container, 'Price per copy (₱)'), '0');
    actions.updateCopyAcquisition.mockResolvedValue({ success: true });
    actions.getBookAdminDetails.mockResolvedValue({ book, copies: [copy(1), {
      ...copy(2), lifecycle: {
        acquisition_method: 'PURCHASED', acquired_on: '2025-01-02', purchase_price: 0,
        disposition_on: null, sale_amount: null, last_lost_on: null,
      },
    }], queue: [] });

    await clickElement(button(container, 'Save acquisition'));

    expect(actions.updateCopyAcquisition).toHaveBeenCalledWith({ id: 'copy-2', acquisition: { method: 'PURCHASED', acquiredOn: '2025-01-02', purchasePrice: '0' } });
    const details = document.getElementById(second?.getAttribute('aria-controls') ?? '');
    expect(details?.querySelector('[role="status"]')).toHaveTextContent('Acquisition details saved');
    expect(container).toHaveTextContent('Bought');
    expect(container).toHaveTextContent('₱0.00');
  });

  it('prefills Lost from the old status menu and keeps an inline server error open for retry', async () => {
    const { container } = await renderInventory();
    await clickElement(button(container, 'Copy actions for ACC-1'));
    await chooseStatus(container, 'Copy status for ACC-1', 'Lost');
    expect(actions.updateBookCopyStatus).not.toHaveBeenCalled();
    expect(button(container, 'Copy actions for ACC-1')).toHaveAttribute('aria-expanded', 'true');
    expect(input(container, 'Sale amount (₱)')).toBeUndefined();
    await typeIntoInput(input(container, 'Date of change'), '2025-01-03');
    actions.recordCopyDisposition.mockResolvedValue({ success: false, error: 'A reservation must be resolved first.' });

    await clickElement(button(container, 'Confirm change'));

    expect(actions.recordCopyDisposition).toHaveBeenCalledWith({ id: 'copy-1', status: 'LOST', occurredOn: '2025-01-03' });
    expect(container.querySelector('[role="alert"]')).toHaveTextContent('A reservation must be resolved first.');
    expect(input(container, 'Date of change')).toHaveValue('2025-01-03');
    // Columns are never narrower than a full date and its calendar icon.
    expect(input(container, 'Date of change')!.closest('fieldset')).toHaveClass('sm:grid-cols-[repeat(auto-fill,minmax(max(9.5rem,30%),1fr))]');
  });

  it('requires sale amount, accepts zero, and reports a waiting queue after recording a sale', async () => {
    const { container } = await renderInventory();
    await clickElement(button(container, 'Copy actions for ACC-1'));
    await clickElement(button(container, 'Record sale, donation, or loss'));
    await changeSelect(container, 'New status', 'SOLD');
    await typeIntoInput(input(container, 'Date of change'), '2025-01-03');

    await submitForm(input(container, 'Sale amount (₱)')?.form);
    expect(actions.recordCopyDisposition).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')).toHaveTextContent('Enter the sale amount');

    await typeIntoInput(input(container, 'Sale amount (₱)'), '0');
    actions.recordCopyDisposition.mockResolvedValue({ success: true, data: { id: 'copy-1', bookId: book.id, status: 'SOLD', queueWaiting: true } });
    actions.getBookAdminDetails.mockResolvedValue({ book, copies: [copy(1, 'SOLD'), copy(2)], queue: [] });
    await clickElement(button(container, 'Confirm change'));

    expect(actions.recordCopyDisposition).toHaveBeenCalledWith({ id: 'copy-1', status: 'SOLD', occurredOn: '2025-01-03', saleAmount: '0' });
    expect(container.querySelector('[role="status"]')).toHaveTextContent(/Sold.*reservation.*waiting/i);
    expect(button(container, 'Record sale, donation, or loss')).toBeUndefined();
  });

  it('keeps held copies out of the disposition form and lets a read-only user see copy details without editing', async () => {
    const { container, rerender } = await renderInventory([copy(1, 'RESERVED'), copy(2, 'BORROWED')]);
    await clickElement(button(container, 'Copy actions for ACC-1'));
    expect(button(container, 'Record sale, donation, or loss')).toBeUndefined();
    await clickElement(button(container, 'Copy actions for ACC-2'));
    await clickElement(button(container, 'Report lost'));
    const status = Array.from(container.querySelectorAll('select')).find((select) => select.value === 'LOST');
    expect(Array.from(status?.options ?? []).map((option) => option.value)).toEqual(['LOST']);

    await rerender(<AdminManagementContent initialBook={book} initialCopies={[copy(1), { ...copy(2), lifecycle: null }]} canManage={false} onClose={vi.fn()} />);
    expect(container).toHaveTextContent('Acquisition not recorded');
    expect(button(container, 'Copy actions for ACC-1')).toBeUndefined();
    expect(button(container, 'Edit acquisition for ACC-2')).toBeUndefined();
    expect(button(container, 'Report lost')).toBeUndefined();
    expect(button(container, 'Record sale, donation, or loss')).toBeUndefined();
    expect(button(container, 'Confirm change')).toBeUndefined();
    expect(button(container, 'Add Copies')).toBeUndefined();
  });

  it('lets a catalog manager date a legacy lost copy and still mark it found through the status menu', async () => {
    const { container } = await renderInventory([copy(1, 'LOST')]);
    await clickElement(button(container, 'Copy actions for ACC-1'));
    await clickElement(button(container, 'Add loss date'));
    await typeIntoInput(input(container, 'Date of change'), '2999-01-03');
    await clickElement(button(container, 'Confirm change'));
    expect(actions.recordCopyDisposition).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')).toHaveTextContent('Date cannot be in the future.');
    await typeIntoInput(input(container, 'Date of change'), '2025-01-03');
    actions.recordCopyDisposition.mockResolvedValue({ success: true, data: { id: 'copy-1', bookId: book.id, status: 'LOST', queueWaiting: false } });
    actions.getBookAdminDetails.mockResolvedValue({ book, copies: [{
      ...copy(1, 'LOST'), lifecycle: {
        acquisition_method: null, acquired_on: null, purchase_price: null,
        disposition_on: null, sale_amount: null, last_lost_on: '2025-01-03',
      },
    }], queue: [] });

    await clickElement(button(container, 'Confirm change'));

    expect(actions.recordCopyDisposition).toHaveBeenCalledWith({ id: 'copy-1', status: 'LOST', occurredOn: '2025-01-03' });
    expect(container).toHaveTextContent('Last reported lost');
    expect(button(container, 'Add loss date')).toBeUndefined();
    actions.updateBookCopyStatus.mockResolvedValue({ success: true });
    await chooseStatus(container, 'Copy status for ACC-1', 'Available');
    expect(actions.updateBookCopyStatus).toHaveBeenCalledWith({ id: 'copy-1', status: 'AVAILABLE' });
  });

  it('records a donation without a sale amount and keeps feedback visible when the active filter hides the row', async () => {
    const { container } = await renderInventory();
    await chooseStatus(container, 'Filter copies by status', 'Available');
    await clickElement(button(container, 'Copy actions for ACC-1'));
    await clickElement(button(container, 'Record sale, donation, or loss'));
    await changeSelect(container, 'New status', 'SOLD');
    await typeIntoInput(input(container, 'Sale amount (₱)'), '100');
    await changeSelect(container, 'New status', 'DONATED_OUT');
    expect(input(container, 'Sale amount (₱)')).toBeUndefined();
    await typeIntoInput(input(container, 'Date of change'), '2025-01-03');
    actions.recordCopyDisposition.mockResolvedValue({ success: true, data: { id: 'copy-1', bookId: book.id, status: 'DONATED_OUT', queueWaiting: false } });
    actions.getBookAdminDetails.mockResolvedValue({ book, copies: [copy(1, 'DONATED_OUT'), copy(2)], queue: [] });

    await clickElement(button(container, 'Confirm change'));

    expect(actions.recordCopyDisposition).toHaveBeenCalledWith({ id: 'copy-1', status: 'DONATED_OUT', occurredOn: '2025-01-03' });
    expect(container).not.toHaveTextContent('ACC-1');
    expect(container.querySelector('[role="status"]')).toHaveTextContent('Donated out');
  });

  it('filters sold and donated-out copies and excludes both from routine QR batches', async () => {
    const { container } = await renderInventory([copy(1), copy(2, 'SOLD'), copy(3, 'DONATED_OUT'), copy(4)]);
    await chooseStatus(container, 'Filter copies by status', 'Sold');
    expect(container).toHaveTextContent('ACC-2');
    expect(container).not.toHaveTextContent('ACC-1');
    await chooseStatus(container, 'Filter copies by status', 'Donated out');
    expect(container).toHaveTextContent('ACC-3');
    expect(container).not.toHaveTextContent('ACC-2');

    await clickElement(button(container, 'Print all QR'));

    const sheet = document.querySelector('[data-qr-print-sheet]');
    expect(sheet).toHaveTextContent('ACC-1');
    expect(sheet).toHaveTextContent('ACC-4');
    expect(sheet).not.toHaveTextContent('ACC-2');
    expect(sheet).not.toHaveTextContent('ACC-3');
  });
});

describe('keyboard and screen reader focus', () => {
  it('moves into a copy form and back to the copy when it closes', async () => {
    actions.updateCopyAcquisition.mockResolvedValue({ success: true });
    const { container } = await renderInventory();
    const open = async (label: string) => {
      const control = button(container, label)!;
      control.focus();
      await clickElement(control);
    };
    const details = () => container.querySelector('#copy-details-copy-1 > div');

    await open('Edit acquisition for ACC-1');
    expect(document.activeElement).toHaveTextContent('Acquisition for ACC-1');
    await open('Cancel');
    expect(document.activeElement).toBe(details());

    await open('Edit acquisition for ACC-1');
    await open('Save acquisition');
    expect(container).toHaveTextContent('Acquisition details saved.');
    expect(document.activeElement).toBe(details());

    await open('Record sale, donation, or loss');
    expect(document.activeElement).toHaveTextContent('Record status change');
    await open('Cancel');
    expect(document.activeElement).toBe(details());
  });

  it('moves into Add copies and back to its button, after Cancel and after adding', async () => {
    const { container } = await renderInventory();
    const open = async (label: string) => {
      const control = button(container, label)!;
      control.focus();
      await clickElement(control);
    };
    for (const finish of ['Cancel', 'Add 1 copy']) {
      await open('Add Copies');
      expect(document.activeElement).toHaveAccessibleName('Add copies');
      await open(finish);
      expect(container.querySelector('form[aria-label="Add copies"]')).toBeNull();
      expect(document.activeElement).toBe(button(container, 'Add Copies'));
    }
    expect(actions.addBookCopies).toHaveBeenCalledTimes(1);
  });

  it('moves into the book form and back, but leaves someone who already went elsewhere', async () => {
    const { container } = await renderInventory();
    await pressKey(container.querySelector('[role="tab"][aria-selected="true"]'), 'ArrowRight');
    // The tabs move the focus on a later tick.
    await vi.waitFor(() => expect(document.activeElement).toBe(container.querySelector('[role="tab"][aria-selected="true"]')));
    expect(document.activeElement).toHaveTextContent('Book information');
    const edit = () => button(container, 'Edit book information')!;
    edit().focus();
    await clickElement(edit());
    expect(document.activeElement?.tagName).toBe('H3');
    button(container, 'Cancel')!.focus();
    await clickElement(button(container, 'Cancel'));
    expect(document.activeElement).toBe(edit());

    await clickElement(edit());
    const tab = container.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')!;
    tab.focus();
    await clickElement(button(container, 'Cancel'));
    expect(document.activeElement).toBe(tab);
  });
});

describe('acquisition details for new copies', () => {
  it('sends one optional acquisition for all initial copies and discards the price when changed to Donated', async () => {
    const { container } = await renderClient(<AddBookClient />);
    expect(input(container, 'Acquisition date')).toBeUndefined();
    await clickElement(button(container, 'Acquisition details'));
    await typeIntoInput(input(container, 'Book Title *'), 'Chemistry');
    await typeIntoInput(input(container, 'Author *'), 'Jose Luna');
    await typeIntoInput(input(container, 'Number of copies'), '3');
    await changeSelect(container, 'Acquisition method', 'PURCHASED');
    await typeIntoInput(input(container, 'Price per copy (₱)'), '100.50');
    await changeSelect(container, 'Acquisition method', 'DONATED');
    expect(input(container, 'Price per copy (₱)')).toBeUndefined();
    await typeIntoInput(input(container, 'Acquisition date'), '2025-01-03');

    await submitForm(container.querySelector('form'));

    expect(actions.createBook).toHaveBeenCalledWith(expect.objectContaining({ copiesCount: 3, acquisition: { method: 'DONATED', acquiredOn: '2025-01-03', purchasePrice: null } }));
  });

  it('validates Add Copies bounds, sends per-copy details and keeps failed input for retry', async () => {
    const { container } = await renderInventory();
    await clickElement(button(container, 'Add Copies'));
    expect(input(container, 'Acquisition date')).toBeUndefined();
    const count = input(container, 'Number of copies to add');
    // Typing past the max snaps back to 50; out-of-range still blocks submit.
    await typeIntoInput(count, '51');
    expect(count).toHaveValue(50);
    await typeIntoInput(count, '0');
    await submitForm(count?.form);
    expect(actions.addBookCopies).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')).toHaveTextContent('1 to 50');
    await typeIntoInput(count, '50');
    await clickElement(button(container, 'Acquisition details'));
    await changeSelect(container, 'Acquisition method', 'PURCHASED');
    await typeIntoInput(input(container, 'Price per copy (₱)'), '15.25');
    actions.addBookCopies.mockResolvedValueOnce({ success: false, error: 'Copy allocation failed.' });

    await clickElement(button(container, 'Add 50 copies'));

    expect(actions.addBookCopies).toHaveBeenCalledWith({ bookId: book.id, copiesCount: 50, acquisition: { method: 'PURCHASED', acquiredOn: null, purchasePrice: '15.25' } });
    expect(container.querySelector('[role="alert"]')).toHaveTextContent('Copy allocation failed.');
    expect(input(container, 'Price per copy (₱)')).toHaveValue(15.25);
  });

  it('sends the first accession number and clears it once the form closes', async () => {
    const { container } = await renderInventory();
    await clickElement(button(container, 'Add Copies'));
    await typeIntoInput(input(container, 'Number of copies to add'), '2');
    await typeIntoInput(input(container, 'First accession number'), ' 8986 ');
    await clickElement(button(container, 'Add 2 copies'));
    expect(actions.addBookCopies).toHaveBeenCalledWith({ bookId: book.id, copiesCount: 2, firstAccession: '8986' });
    await clickElement(button(container, 'Add Copies'));
    expect(input(container, 'First accession number')).toHaveValue('');
  });

  it('shows where a copy differs from its title and saves a corrected accession number and shelf', async () => {
    const { container } = await renderInventory([{ ...copy(1), section: 'Reference' }, copy(2)]);
    await clickElement(button(container, 'Copy actions for ACC-1'));
    expect(container.querySelector('dl')).not.toBeNull();
    expect(container).toHaveTextContent('SectionReference');
    await clickElement(button(container, 'Edit accession and shelf'));
    expect(input(container, 'Accession number')).toHaveValue('ACC-1');
    await typeIntoInput(input(container, 'Accession number'), 'bad number');
    await submitForm(input(container, 'Accession number')?.form);
    expect(container.querySelector('[role="alert"]')).toHaveTextContent('letters, numbers or hyphens');
    expect(actions.updateCopyDetails).not.toHaveBeenCalled();

    await typeIntoInput(input(container, 'Accession number'), '4622');
    await typeIntoInput(input(container, 'Section'), '');
    await typeIntoInput(input(container, 'Shelf location'), 'B2');
    actions.updateCopyDetails.mockResolvedValueOnce({ success: false, error: 'That accession number is already used by another copy. Nothing was saved.' });
    await submitForm(input(container, 'Accession number')?.form);
    expect(container.querySelector('[role="alert"]')).toHaveTextContent('already used');
    expect(input(container, 'Accession number')).toHaveValue('4622');

    actions.updateCopyDetails.mockResolvedValueOnce({ success: true });
    await submitForm(input(container, 'Accession number')?.form);
    expect(actions.updateCopyDetails).toHaveBeenLastCalledWith({
      id: 'copy-1', accession_number: '4622', section: null, location: 'B2', call_number: null, author_number: null,
    });
    expect(container).toHaveTextContent('Print a new label');
  });

  it('hides the accession editor from staff who cannot manage inventory', async () => {
    const { container } = await renderInventory([copy(1)], false);
    expect(button(container, 'Edit accession and shelf')).toBeUndefined();
  });

  it('edits the title fields and shows the copyright text in place of the year', async () => {
    actions.updateBook.mockResolvedValue({ success: true, data: book });
    const { container } = await renderClient(<AdminManagementContent
      initialBook={{ ...book, publisher: 'Rex', edition: '2nd', author_number: 'L97', copyright_text: '1998-99', published_year: 1998 }}
      initialCopies={[copy(1)]} canManage onClose={vi.fn()} />);
    const tab = Array.from(container.querySelectorAll('[role="tab"]')).find((item) => item.textContent === 'Book information');
    await pressKey(tab, 'Enter');
    for (const text of ['Rex', '2nd', 'L97', '1998-99']) expect(container).toHaveTextContent(text);
    expect(container).toHaveTextContent('Published year1998-99');
    await clickElement(button(container, 'Edit book information'));
    expect(input(container, 'Publisher')).toHaveValue('Rex');
    await typeIntoInput(input(container, 'Publisher'), 'Vibal');
    await typeIntoInput(input(container, 'Edition or volume'), '');
    await submitForm(input(container, 'Publisher')?.form);
    expect(actions.updateBook).toHaveBeenCalledWith({ id: book.id, bookData: expect.objectContaining({
      publisher: 'Vibal', edition: null, author_number: 'L97', copyright_text: '1998-99',
    }) });
  });

  it('normalizes hyphenated ISBN input to clean digits when saving a title without an ISBN', async () => {
    actions.updateBook.mockResolvedValue({ success: true, data: { ...book, isbn: '9780132350884' } });
    const { container } = await renderClient(
      <AdminManagementContent initialBook={{ ...book, isbn: undefined }} initialCopies={[copy(1)]} canManage onClose={vi.fn()} />
    );
    const tab = Array.from(container.querySelectorAll('[role="tab"]')).find((item) => item.textContent === 'Book information');
    await pressKey(tab, 'Enter');
    await clickElement(button(container, 'Edit book information'));
    await typeIntoInput(input(container, 'ISBN'), '978-0-13-235088-4');
    await submitForm(input(container, 'ISBN')?.form);
    expect(actions.updateBook).toHaveBeenCalledWith({
      id: book.id,
      bookData: expect.objectContaining({ isbn: '9780132350884' }),
    });
  });
});
