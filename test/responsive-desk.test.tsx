import * as React from 'react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderClient, cleanupClients, clickElement, typeIntoInput } from './helpers/render';

/** Layout fixes on the desk screens: circulation, attendance, inventory and book management. */

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt }: { src: string; alt?: string }) => <img src={src} alt={alt ?? ''} />,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock('@/lib/actions/catalog', () => ({
  getCategories: vi.fn().mockResolvedValue([]),
  getBookAdminDetails: vi.fn().mockResolvedValue({ book: null, copies: [], queue: [] }),
}));
vi.mock('@/lib/actions/reservations', () => ({ staffCancelReservation: vi.fn() }));
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,QR') } }));
vi.mock('@/components/providers/PreferencesProvider', () => ({
  usePreferences: () => ({ role: 'librarian', profile: { status: 'ACTIVE' }, preferences: {}, updatePreferences: vi.fn() }),
}));
vi.mock('@/hooks/use-scanner', () => ({
  useScanner: () => ({
    cameraOpen: false, startScanner: vi.fn(), stopCamera: vi.fn(), isInitializing: false,
    cameraIssue: null, scannerId: 'scanner', switchCamera: vi.fn(), hasMultipleCameras: false,
  }),
}));

import { BorrowingBlockPanel } from '@/components/circulation/BorrowingBlockPanel';
import { BookConditionCheck } from '@/components/circulation/BookConditionCheck';
import { ReviewStep } from '@/components/circulation/steps/ReviewStep';
import { ScanStep } from '@/components/circulation/steps/ScanStep';
import { AttendanceTable } from '@/app/(authenticated)/attendance/AttendanceTable';
import { ManualEntry } from '@/app/(authenticated)/attendance/ManualEntry';
import { AttendanceScanner } from '@/app/(authenticated)/attendance/AttendanceScanner';
import { InventoryTable } from '@/components/inventory/InventoryTable';
import { ModernBookCard } from '@/components/inventory/ModernBookCard';
import { InventoryReportPreview } from '@/components/inventory/InventoryReportPreview';
import { PrintLabelsByAccession } from '@/components/inventory/PrintLabelsByAccession';
import { BookDetailsForm } from '@/components/catalog/add/BookDetailsForm';
import { CoverUploader } from '@/components/catalog/add/CoverUploader';
import { BookInfoPanel } from '@/components/catalog/admin/BookInfoPanel';
import { AddCopiesForm } from '@/components/catalog/admin/AddCopiesForm';
import { CopiesPanel } from '@/components/catalog/admin/CopiesPanel';
import { QRPrinterModal } from '@/components/qr-printer-modal';
import { BatchTaskProvider } from '@/components/providers/BatchTaskProvider';
import type { Book, BookCopyWithReservation } from '@/lib/types';

const book = {
  id: 'b1', title: 'A Very Long Title', author: 'First Author, Second Author', isbn: '9780201633610',
  location: 'Shelf J5', dewey_decimal: '320.1', available_copies: 1, total_copies: 2, is_active: true, tags: [],
} as unknown as Book;

const byText = (root: ParentNode, selector: string, text: string) =>
  Array.from(root.querySelectorAll<HTMLElement>(selector)).find((el) => el.textContent?.trim() === text)!;
const has = (el: Element | null | undefined, ...classes: string[]) => {
  expect(el).toBeTruthy();
  for (const name of classes) expect((el!.getAttribute('class') ?? '').split(/\s+/)).toContain(name);
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ jobs: [] }))));
});
afterEach(() => {
  cleanupClients();
  vi.unstubAllGlobals();
});

describe('circulation desk layout', () => {
  it('spaces the condition check evenly: the hidden legend adds no gap', async () => {
    const onChange = vi.fn();
    const { container } = await renderClient(<BookConditionCheck stage="borrow" value={null} onChange={onChange} />);
    const fieldset = container.querySelector('fieldset')!;
    has(fieldset, 'flex', 'flex-col', 'gap-4');
    expect(fieldset.className).not.toContain('space-y-4');
    await clickElement(container.querySelector('input[type=radio]'));
    expect(onChange).toHaveBeenCalledTimes(1);
    // On a phone the hint runs over several lines, so the box is taller there.
    has(container.querySelector('textarea'), 'max-sm:min-h-28');
  });

  it('lets a long patron ID wrap and keeps the two review cards the same height', async () => {
    const { container } = await renderClient(
      <ReviewStep type="checkout" studentName="Ben" studentId="FAC-DEMO.GALANG" copyCode="QR-1" bookTitle="T" dueDate="Dec 27" />,
    );
    expect(byText(container, 'span', 'QR-1').innerHTML).toBe('QR-<wbr>1');
    const id = byText(container, 'p', 'FAC-DEMO.GALANG');
    has(id, 'break-words', 'text-base', 'min-[25rem]:text-xl');
    has(id.parentElement!.parentElement, 'h-full');
    // A long name breaks inside its card instead of widening it past the screen.
    has(byText(container, 'p', 'Ben'), '[overflow-wrap:anywhere]');
    has(id.closest('.grid'), 'grid-cols-1');
  });

  it('gives Start camera the full row on phones', async () => {
    const onScan = vi.fn().mockResolvedValue(true);
    const { container } = await renderClient(
      <ScanStep hint="Scan or type a code." title="Scan item" description="d" placeholder="p" actionLabel="Verify" isProcessing={false} onScan={onScan} />,
    );
    has(byText(container, 'button', 'Start camera'), 'max-sm:w-full');
  });
});

describe('borrowing block', () => {
  it('fills the phone row with its buttons and still needs a reason of 10 characters', async () => {
    const onOverride = vi.fn();
    const { container } = await renderClient(<BorrowingBlockPanel canOverride onOverride={onOverride} onReset={vi.fn()} />);
    const override = byText(container, 'button', 'Override');
    has(override.parentElement, 'flex-wrap', 'max-sm:[&>*]:flex-auto');
    await clickElement(override);
    has(container.querySelector('textarea'), 'max-sm:min-h-32');
    await typeIntoInput(container.querySelector('textarea'), 'too short');
    await clickElement(byText(container, 'button', 'Continue'));
    expect(onOverride).not.toHaveBeenCalled();
    expect(container.querySelector('[role=alert]')).toHaveTextContent('between 10 and 300');
    await typeIntoInput(container.querySelector('textarea'), 'Approved by the dean');
    await clickElement(byText(container, 'button', 'Continue'));
    expect(onOverride).toHaveBeenCalledWith('Approved by the dean');
  });

  it('offers staff who cannot override only a way back', async () => {
    const onReset = vi.fn();
    const { container } = await renderClient(<BorrowingBlockPanel canOverride={false} onOverride={vi.fn()} onReset={onReset} />);
    expect(byText(container, 'button', 'Override')).toBeUndefined();
    await clickElement(byText(container, 'button', 'Start over'));
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});

describe('attendance layout', () => {
  const records = [{ id: 'a1', check_in_at: '2026-12-24T01:00:00Z', check_out_at: null, notes: null, profiles: { full_name: 'Ana', student_id: 'S-1' } }];

  it('keeps the date on one line and lets the card columns stack when there is no room for two', async () => {
    const { container } = await renderClient(<AttendanceTable history={records as never} sort="checkin-desc" onSortChange={vi.fn()} />);
    has(container.querySelector('tbody time')!.parentElement, 'whitespace-nowrap');
    has(container.querySelector('article dl'), 'grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))]');
  });

  it('gives the dismiss button a finger-sized target and it still dismisses', async () => {
    const desk = {
      mode: 'in' as const, setMode: vi.fn(), isProcessing: false, isBlocked: () => false, warning: null,
      record: vi.fn().mockResolvedValue({ ok: false, message: 'Card not found' }),
    };
    const { container } = await renderClient(<ManualEntry desk={desk as never} isOpen onOpenChange={vi.fn()} />);
    await typeIntoInput(container.querySelector<HTMLInputElement>('#attendance-card-id'), 'X');
    await act(async () => container.querySelector('form')!.requestSubmit());
    const dismiss = container.querySelector('button[aria-label="Dismiss message"]');
    has(dismiss, 'touch:size-10');
    await clickElement(dismiss);
    expect(container.textContent).not.toContain('Card not found');
  });

  it('keeps the scanner title clear of the close button and shrinks the camera on short screens', async () => {
    const desk = { mode: 'in', setMode: vi.fn(), isProcessing: false, isBlocked: () => false, warning: null, record: vi.fn() };
    const { container } = await renderClient(<AttendanceScanner desk={desk as never} />);
    await clickElement(container.querySelector('button[aria-label="Scan QR"]'));
    const dialog = document.querySelector('[role=dialog]')!;
    has(dialog.querySelector('h2')!.parentElement, 'px-6');
    // Very large text on a short screen needs the full width back for the camera button.
    has(dialog.querySelector('#scanner')!.parentElement, 'max-w-[min(280px,50dvh)]', '[@media(max-height:14rem)]:max-w-[280px]');
    const modes = [...dialog.querySelectorAll('[aria-label="Scanner attendance mode"] button')];
    expect(modes.map((item) => item.textContent)).toEqual(['Check-In', 'Check-Out']);
    for (const item of modes) has(item.querySelector('svg'), 'max-[14rem]:hidden');
  });
});

describe('inventory layout', () => {
  it('shows two lines of a title and leaves cards or table to the room there is, not the viewport', async () => {
    const { container } = await renderClient(<InventoryTable books={[book]} />);
    const cell = container.querySelector('tbody td')!;
    has(cell, 'min-w-[12rem]');
    has(cell.querySelector('p'), 'line-clamp-2');
    expect(container.querySelector('table')!.className).not.toContain('md:table');
    expect(container.innerHTML).not.toContain('md:hidden');
  });

  it('aligns card labels with their values and does not cut the author to one line', async () => {
    const { container } = await renderClient(<ModernBookCard book={book} />);
    has(container.querySelector('dl > div'), 'items-start');
    const author = byText(container, 'p', 'by First Author, Second Author');
    has(author, 'line-clamp-2');
    expect(author.className).not.toContain('truncate');
  });

  it('shows the whole section name on a book card, wrapping it instead of cutting it', async () => {
    const section = 'Filipiniana, Theses and Special Collections';
    const { container } = await renderClient(<ModernBookCard book={{ ...book, section }} />);
    const label = byText(container, 'span', section);
    has(label, 'min-w-0', 'break-words');
    expect(label.className).not.toMatch(/truncate|line-clamp|max-w-/);
    has(label.previousElementSibling, 'shrink-0'); // the copy count keeps its width
  });

  it('keeps the report preview inside narrow and short screens', async () => {
    await renderClient(
      <InventoryReportPreview open onOpenChange={vi.fn()} rows={[{ Title: 'x' }]} columnHeaders={['Title']}
        filterSummary="All" onExportExcel={vi.fn()} isExporting={false} />,
    );
    const dialog = document.querySelector('[role=dialog]')!;
    expect(dialog.className.split(/\s+/)).not.toContain('w-full');
    has(dialog, '[@media(max-height:31.25rem)]:!p-4', 'max-h-[88dvh]');
    has(byText(dialog, 'button', 'Print').parentElement, 'max-sm:[&>*]:flex-auto');
  });

  it('gives the inline "Find a book" link a finger-sized area', async () => {
    const onFindBook = vi.fn();
    const { container } = await renderClient(<PrintLabelsByAccession onFindBook={onFindBook} />);
    const link = byText(container, 'button', 'Find a book in Inventory');
    has(link, 'tap-area');
    await clickElement(link);
    expect(onFindBook).toHaveBeenCalledTimes(1);
  });
});

describe('add and manage book layout', () => {
  it('puts Author number beside Call number and limits the cover when the page is one column', async () => {
    const empty = {
      title: '', author: '', categoryId: '', section: '', location: '', copies: 1, tags: '', dewey_decimal: '', isbn: '',
      description: '', published_year: '', edition: '', publisher: '', author_number: '', copyright_text: '', is_fiction: false,
    };
    const { container } = await renderClient(<BookDetailsForm formData={empty} onUpdate={vi.fn()} categories={[]} hideIsbnField />);
    const authorNumber = byText(container, 'label', 'Author number').parentElement!;
    expect(authorNumber.className).not.toContain('col-span');
    // Category names are typed by the library, so a long one wraps.
    has(byText(container, 'label', 'Category').parentElement!.querySelector('[role="combobox"]'), 'h-auto', 'whitespace-normal');

    const cover = await renderClient(<CoverUploader coverPreviewUrl={null} coverUrl="" onCoverSelected={vi.fn()} />);
    has(cover.container.querySelector('.aspect-\\[2\\/3\\]'), 'max-w-64', 'lg:[@container(min-width:42rem)]:max-w-none', 'mx-auto');
    // The label over the cover wraps inside its button instead of being cut.
    has(byText(cover.container, 'button', 'Upload Image'), 'h-auto', 'min-h-8', 'max-w-full', 'whitespace-normal');
  });

  it('lays the edit form out in pairs, with no uneven column spans left', async () => {
    const { container } = await renderClient(<BookInfoPanel book={book} canManage onChanged={vi.fn()} onArchived={vi.fn()} />);
    await clickElement(byText(container, 'button', 'Edit book information'));
    const grid = container.querySelector('fieldset > div')!;
    has(grid, 'sm:grid-cols-2');
    expect(grid.innerHTML).not.toMatch(/lg:col-span/);
    has(grid.firstElementChild, 'sm:col-span-2');
    has(byText(grid, 'label', 'Category').parentElement!.querySelector('[role="combobox"]'), 'h-auto', 'min-h-11', 'whitespace-normal');
    // The save bar only follows the page where it leaves room for the field being typed in.
    const bar = byText(container, 'button', 'Save Changes').parentElement!.parentElement!;
    has(bar, '[@media(min-height:37.5rem)]:sticky');
    expect(bar.classList.contains('sticky')).toBe(false);
  });

  it('keeps the first accession box wide enough to type in', async () => {
    const onClose = vi.fn();
    const { container } = await renderClient(<AddCopiesForm bookId="b1" onAdded={vi.fn()} onClose={onClose} />);
    has(container.querySelector('input[aria-label="First accession number"]')!.parentElement, 'min-w-[min(12rem,100%)]');
    await clickElement(byText(container, 'button', 'Cancel'));
    expect(onClose).toHaveBeenCalled();
  });

  it('fills the phone width with the copy filter and copy buttons', async () => {
    const copy = { id: 'c1', qr_string: 'QR-1', accession_number: 'ACC-1', status: 'AVAILABLE' } as BookCopyWithReservation;
    const { container } = await renderClient(<CopiesPanel book={book} copies={[copy]} canManage onChanged={vi.fn()} />);
    has(container.querySelector('[aria-label="Filter copies by status"]'), 'max-sm:flex-1');
    const qr = byText(container, 'span', 'QR-1');
    expect(qr.innerHTML).toBe('QR-<wbr>1');
    expect(qr.className).not.toContain('break-all');
    has(container.querySelector('button[aria-label="Copy actions for ACC-1"]')!.parentElement, 'max-sm:w-full', 'max-sm:[&>*]:flex-auto');
  });

  it('scrolls the QR labels and keeps Print and Cancel outside the scrolling part', async () => {
    const { container } = await renderClient(<QRPrinterModal bookTitle="T" labels={[{ qrString: 'QR-1' }, { qrString: 'QR-2' }]} />);
    await clickElement(container.querySelector('button'));
    const dialog = document.querySelector('[role=dialog]')!;
    has(dialog, 'max-h-[90dvh]', 'flex-col');
    const print = byText(dialog, 'button', 'Print Labels');
    has(print.parentElement, 'shrink-0');
    expect(print.closest('.overflow-y-auto')).toBe(dialog);
  });
});

describe('import progress panel', () => {
  it('fits a short screen and has finger-sized controls', async () => {
    const item = { id: 'i1', isbn: '9780201633610', book_id: null, status: 'failed', metadata_status: 'pending', cover_status: 'pending', title: null, attempts: 1, error: 'x', next_attempt_at: null };
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ jobs: [{ id: 'j1', label: 'ISBN import', created_at: '2026-12-24T00:00:00Z', items: [item] }] })));
    const { container } = await renderClient(<BatchTaskProvider><span /></BatchTaskProvider>);
    await act(async () => {});
    const panel = container.querySelector('aside[aria-label="Catalog import progress"]')!;
    has(panel.firstElementChild, 'max-h-[calc(100dvh-3rem)]', 'overflow-y-auto');
    has(panel.querySelector('button[aria-label="Dismiss completed import"]'), 'touch:h-11', 'touch:w-11');
    await clickElement(panel.querySelector('button[aria-label="Expand import details"]'));
    has(byText(panel, 'button', 'Retry failed items'), 'touch:min-h-11');
  });
});
