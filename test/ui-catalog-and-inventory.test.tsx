import { createRequire } from 'node:module';
import * as React from 'react';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  renderClient,
  cleanupClients,
  clickElement,
  selectOption,
  typeIntoInput,
  submitForm,
  pressKey,
} from './helpers/render';
import { withLive } from './helpers/realtime';

/** Radix tabs switch on keyboard or mouse down, not a plain click. */
const batchTab = (label: string) => pressKey(Array.from(document.querySelectorAll('[role="tab"]')).find((item) => item.textContent === label), 'Enter');
const selectExportContents = (value: string) => clickElement(document.querySelector(`input[type="radio"][value="${value}"]`));
const selectBookListFormat = (value: string) => selectOption(document.querySelector('select[aria-label="Book list format"]'), value);

// --- External boundary mocks ---
const mockRouterPush = vi.fn();
const mockRouterReplace = vi.fn();
const mockRouterRefresh = vi.fn();
const mockRouter = {
  push: mockRouterPush,
  replace: mockRouterReplace,
  refresh: mockRouterRefresh,
};
let mockSearchParamsString = '';

vi.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => new URLSearchParams(mockSearchParamsString),
}));

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    fill: _fill,
    priority: _priority,
    unoptimized: _unoptimized,
    ...rest
  }: React.ImgHTMLAttributes<HTMLImageElement> & {
    fill?: boolean;
    priority?: boolean;
    unoptimized?: boolean;
  }) => {
    void _fill;
    void _priority;
    void _unoptimized;
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={alt ?? ''} {...rest} />;
  },
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
const mockToastInfo = vi.fn();
vi.mock('sonner', () => ({
  toast: {
    success: (...args: unknown[]) => mockToastSuccess(...args),
    error: (...args: unknown[]) => mockToastError(...args),
    info: (...args: unknown[]) => mockToastInfo(...args),
  },
}));

const mockUpdateBookCopyStatus = vi.fn();
const mockUpdateBook = vi.fn();
const mockSoftDeleteBook = vi.fn();
const mockRestoreBook = vi.fn();
const mockGetBookAdminDetails = vi.fn();
const mockGetBookPublicDetails = vi.fn();
const mockAddBookCopies = vi.fn();
const mockGetCategories = vi.fn();
const mockGetBooksForExport = vi.fn();
const mockGetCopyRecordsForExport = vi.fn();
const mockBatchImportBooks = vi.fn();
const mockPreviewBatchImport = vi.fn();
const mockLookupAndImportISBN = vi.fn();
const mockCreateBook = vi.fn();

vi.mock('@/lib/actions/catalog', () => ({
  updateBookCopyStatus: (...args: unknown[]) => mockUpdateBookCopyStatus(...args),
  updateBook: (...args: unknown[]) => mockUpdateBook(...args),
  softDeleteBook: (...args: unknown[]) => mockSoftDeleteBook(...args),
  restoreBook: (...args: unknown[]) => mockRestoreBook(...args),
  getBookAdminDetails: (...args: unknown[]) => mockGetBookAdminDetails(...args),
  getBookPublicDetails: (...args: unknown[]) => mockGetBookPublicDetails(...args),
  addBookCopies: (...args: unknown[]) => mockAddBookCopies(...args),
  getSavedRegisterCopies: async () => [],
  getCategories: (...args: unknown[]) => mockGetCategories(...args),
  getBooksForExport: (...args: unknown[]) => mockGetBooksForExport(...args),
  getCopyRecordsForExport: (...args: unknown[]) => mockGetCopyRecordsForExport(...args),
  batchImportBooks: (...args: unknown[]) => mockBatchImportBooks(...args),
  previewBatchImport: (...args: unknown[]) => mockPreviewBatchImport(...args),
  lookupAndImportISBN: (...args: unknown[]) => mockLookupAndImportISBN(...args),
  createBook: (...args: unknown[]) => mockCreateBook(...args),
}));

const mockFetchISBNDetails = vi.fn();
vi.mock('@/lib/actions/isbn-lookup', () => ({
  fetchISBNDetails: (...args: unknown[]) => mockFetchISBNDetails(...args),
}));

const mockCancelReservation = vi.fn();
const mockGetBookAvailabilityStatus = vi.fn();
const mockStaffCancelReservation = vi.fn();
vi.mock('@/lib/actions/reservations', () => ({
  cancelReservation: (...args: unknown[]) => mockCancelReservation(...args),
  staffCancelReservation: (...args: unknown[]) => mockStaffCancelReservation(...args),
  getBookAvailabilityStatus: (...args: unknown[]) => mockGetBookAvailabilityStatus(...args),
}));

const mockCreateClient = vi.fn();
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => mockCreateClient(),
}));

const mockQRToDataURL = vi.fn();
vi.mock('qrcode', () => ({
  default: {
    toDataURL: (...args: unknown[]) => mockQRToDataURL(...args),
  },
}));

const mockToPng = vi.hoisted(() => vi.fn());
vi.mock('html-to-image', () => ({
  toPng: mockToPng,
}));
// Work around Vitest v4 concurrent dynamic-import bug where the 2nd Promise.all import('html-to-image')
// falls through to Node's CJS module: patch the underlying CJS export before it is wrapped.
const nodeRequire = createRequire(import.meta.url);
const cjsHtmlToImage = nodeRequire('html-to-image') as { toPng: (...args: unknown[]) => Promise<string> };
cjsHtmlToImage.toPng = (...args: unknown[]) => mockToPng(...args);

const mockXlsxWriteFile = vi.fn();
vi.mock('xlsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('xlsx')>();
  return {
    ...actual,
    writeFile: (...args: unknown[]) => mockXlsxWriteFile(...args),
  };
});

import { BatchTaskProvider } from '@/components/providers/BatchTaskProvider';
import { PreferencesProvider } from '@/components/providers/PreferencesProvider';
import { StatusBanner } from '@/components/catalog/StatusBanner';
import { CatalogBookDetails } from '@/components/catalog/CatalogBookDetails';
import {
  ReservationQueuePanel,
  formatTimeLeft,
  type ReservationQueueEntry,
} from '@/components/catalog/admin/ReservationQueuePanel';
import { QRPrinterModal } from '@/components/qr-printer-modal';
import { ISBNLookupBar } from '@/components/catalog/add/ISBNLookupBar';
import { CoverUploader } from '@/components/catalog/add/CoverUploader';
import { BookDetailsForm } from '@/components/catalog/add/BookDetailsForm';
import { AddBookClient } from '@/app/(authenticated)/inventory/add/AddBookClient';
import { AdminManagementContent } from '@/components/catalog/AdminManagementContent';
import { BookDetailModal } from '@/components/catalog/BookDetailModal';
import { ModernBookCard } from '@/components/inventory/ModernBookCard';
import { StudentBookCard } from '@/components/library/StudentBookCard';
import { InventoryGrid } from '@/components/inventory/InventoryGrid';
import { ModernInventoryClient } from '@/components/inventory/ModernInventoryClient';
import MyCardContainer from '@/components/library/MyCardContainer';
import type { Book, BookCopyWithReservation, Category, ProfileData } from '@/lib/types';
import type { BookDetail, AvailabilityStatus } from '@/components/catalog/types';

// --- DOM polyfills for Radix UI / jsdom ---
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
if (typeof Element !== 'undefined') {
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
}

function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll('button')).find((btn) =>
    btn.textContent?.toLowerCase().includes(text.toLowerCase())
  ) as HTMLButtonElement | undefined;
}

async function selectRadixOption(trigger: Element | null | undefined, optionText: string) {
  if (!trigger) throw new Error('Expected Select trigger element');
  await pressKey(trigger, 'Enter');
  const options = Array.from(document.body.querySelectorAll('[role="option"]'));
  const target = options.find((opt) =>
    opt.textContent?.toLowerCase().includes(optionText.toLowerCase())
  );
  if (!target) {
    throw new Error(`Select option "${optionText}" not found among: ${options.map((o) => o.textContent).join(', ')}`);
  }
  await clickElement(target);
}

/** The import form loads when Batch Operations opens. */
const importFormReady = () => vi.waitFor(async () => {
  await flushPromises();
  expect(document.body.querySelector('input[type="file"]')).not.toBeNull();
});

async function flushPromises(ms = 0) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

function makeBook(overrides: Partial<Book> = {}): Book {
  return {
    id: 'book-1',
    title: 'Clean Architecture',
    author: 'Robert C. Martin',
    isbn: '9780134494166',
    cover_url: 'https://example.com/clean-arch.jpg',
    section: 'CS Reference',
    location: 'Shelf A-2',
    category_id: 'cat-1',
    description: 'Software structure and design.',
    published_year: 2017,
    total_copies: 4,
    available_copies: 2,
    is_active: true,
    categories: { name: 'Computer Science' },
    tags: ['Architecture', 'Design', 'OOP', 'SOLID'],
    dewey_decimal: '005.1',
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeCopy(overrides: Partial<BookCopyWithReservation> = {}): BookCopyWithReservation {
  return {
    id: 'copy-1111-2222',
    book_id: 'book-1',
    status: 'AVAILABLE',
    qr_string: 'QR-0001',
    accession_number: 'ACC-0001',
    created_at: '2026-01-01T00:00:00Z',
    reservation: null,
    ...overrides,
  };
}

function makeQueueEntry(overrides: Partial<ReservationQueueEntry> = {}): ReservationQueueEntry {
  return {
    id: 'res-1',
    status: 'READY',
    queue_position: 1,
    hold_expires_at: new Date(Date.now() + 26 * 3600000).toISOString(),
    created_at: '2026-11-10T00:00:00Z',
    profiles: {
      full_name: 'Maria Clara',
      student_id: '2024-0001',
      avatar_url: null,
    },
    ...overrides,
  } as ReservationQueueEntry;
}

describe('Catalog, Inventory, Library & QR UI Components', () => {
  const channelMock = {
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn().mockReturnThis(),
  };
  const removeChannelMock = vi.fn();

  beforeAll(async () => {
    await import('html-to-image');
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParamsString = '';
    mockCreateClient.mockReturnValue({
      channel: vi.fn().mockReturnValue(channelMock),
      removeChannel: removeChannelMock,
    });
    mockGetCategories.mockResolvedValue([
      { id: 'cat-1', name: 'Computer Science' },
      { id: 'cat-2', name: 'Literature' },
    ]);
    mockQRToDataURL.mockResolvedValue('data:image/png;base64,MOCK_QR');
    mockToPng.mockResolvedValue('data:image/png;base64,MOCK_CARD');
  });

  afterEach(() => {
    cleanupClients();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('StatusBanner', () => {
    const baseAvail: AvailabilityStatus = {
      nextAvailableDate: null,
      hasReservation: false,
      isReady: false,
      queuePosition: null,
      holdExpiresAt: null,
      reservationId: null,
    };

    it('renders all four availability states in full and compact variants', async () => {
      const futureIso = '2026-12-20T12:00:00Z';
      const handle = await renderClient(
        <StatusBanner
          book={{ available_copies: 0 }}
          availability={{ ...baseAvail, isReady: true, hasReservation: true, holdExpiresAt: futureIso }}
          variant="full"
        />
      );
      expect(handle.container).toHaveTextContent('Copy Ready for Pickup');
      expect(handle.container).toHaveTextContent('Claim at the desk by');

      await handle.rerender(
        <StatusBanner
          book={{ available_copies: 0 }}
          availability={{ ...baseAvail, isReady: true, hasReservation: true, holdExpiresAt: futureIso }}
          variant="compact"
        />
      );
      expect(handle.container).toHaveTextContent('Ready for Pickup');
      expect(handle.container).toHaveTextContent('Pick up by');
      const readyBanner = handle.container.firstElementChild as HTMLElement;
      expect(readyBanner).toHaveClass('border', 'border-border', 'bg-muted/50');
      expect(readyBanner).not.toHaveClass('status-success');
      expect(readyBanner.querySelector('[aria-hidden="true"]')).toHaveClass('status-success');
      expect(readyBanner.querySelector('p:last-child')).toHaveTextContent('Pick up by Sun, Dec 20');
      expect(readyBanner.querySelector('p:last-child')).toHaveClass('text-muted-foreground');

      await handle.rerender(
        <StatusBanner
          book={{ available_copies: 0 }}
          availability={{ ...baseAvail, hasReservation: true, queuePosition: 3 }}
          variant="full"
        />
      );
      expect(handle.container).toHaveTextContent('Queue Position #3');
      expect(handle.container).toHaveTextContent('when a copy is assigned to you');

      await handle.rerender(
        <StatusBanner
          book={{ available_copies: 0 }}
          availability={{ ...baseAvail, hasReservation: true, queuePosition: 2 }}
          variant="compact"
        />
      );
      expect(handle.container).toHaveTextContent('Queue position #2');

      await handle.rerender(
        <StatusBanner book={{ available_copies: 1 }} availability={baseAvail} variant="full" />
      );
      expect(handle.container).toHaveTextContent('1 copy on shelf');

      await handle.rerender(
        <StatusBanner book={{ available_copies: 3 }} availability={baseAvail} variant="compact" />
      );
      expect(handle.container).toHaveTextContent('3 copies on shelf');
      const onShelf = handle.container.firstElementChild as HTMLElement;
      expect(onShelf).not.toHaveClass('status-success');
      expect(onShelf).toHaveClass('border', 'border-border', 'bg-muted/50');
      expect(onShelf.querySelector('svg')).toHaveClass('text-primary');

      await handle.rerender(
        <StatusBanner
          book={{ available_copies: 0 }}
          availability={{ ...baseAvail, nextAvailableDate: futureIso }}
          variant="full"
        />
      );
      expect(handle.container).toHaveTextContent('Currently Unavailable');
      expect(handle.container).toHaveTextContent('Estimated availability');

      await handle.rerender(
        <StatusBanner book={{ available_copies: 0 }} availability={baseAvail} variant="full" />
      );
      expect(handle.container).toHaveTextContent('Join the queue to be first in line');

      await handle.rerender(
        <StatusBanner book={{ available_copies: 0 }} availability={baseAvail} variant="compact" />
      );
      expect(handle.container).toHaveTextContent('Currently Unavailable');
    });
  });

  describe('CatalogBookDetails', () => {
    const detail: BookDetail = {
      id: 'book-1', title: 'Clean Code', author: 'Robert C. Martin', isbn: null, cover_url: null,
      section: null, location: null, available_copies: 2, total_copies: 3, categories: null, tags: [],
    };
    const avail: AvailabilityStatus = {
      nextAvailableDate: null, hasReservation: false, isReady: false,
      queuePosition: null, holdExpiresAt: null, reservationId: null,
    };

    it('renders a bordered banner-shaped placeholder while availability loads, then the on-shelf banner in the same box shape', async () => {
      const handle = await renderClient(<CatalogBookDetails book={detail} availability={avail} isAvailabilityLoading />);
      const placeholder = handle.container.querySelector('[role="status"]') as HTMLElement;
      expect(placeholder.tagName).toBe('DIV');
      expect(placeholder).toHaveClass('flex', 'items-center', 'gap-2.5', 'rounded-lg', 'border', 'border-border', 'bg-muted/50', 'px-3', 'py-2.5');
      expect(placeholder).toHaveTextContent('Checking availability…');
      expect(placeholder.querySelector('.animate-pulse.size-4')).not.toBeNull();
      expect(handle.container).not.toHaveTextContent('on shelf');
      // On the narrowest phone a smaller cover leaves room for long title words.
      expect(handle.container.querySelector('section[aria-label="Book overview"] .shrink-0')).toHaveClass('w-16', 'max-[18.6875rem]:w-12');
      const category = [...handle.container.querySelectorAll('dt')].find((dt) => dt.textContent === 'Category')!;
      expect(category.closest('dl')).toHaveClass('grid-cols-2', 'max-[18.6875rem]:grid-cols-1');

      await handle.rerender(<CatalogBookDetails book={detail} availability={avail} isAvailabilityLoading={false} />);
      expect(handle.container.querySelector('[role="status"]')).toBeNull();
      expect(handle.container).toHaveTextContent('2 copies on shelf');
      const banner = [...handle.container.querySelectorAll('p')].find((p) => p.textContent === '2 copies on shelf')!.closest('.rounded-lg') as HTMLElement;
      expect(banner).toHaveTextContent('2 copies on shelf');
      expect(banner).not.toHaveClass('status-success');
    });
  });

  describe('ReservationQueuePanel & formatTimeLeft', () => {
    it('formats relative time across unmounted, expired, days, hours, and under-1h states', () => {
      expect(formatTimeLeft(new Date(Date.now() - 1000).toISOString())).toBe('Expired');
      expect(formatTimeLeft(new Date(Date.now() + 50 * 3600000).toISOString())).toMatch(/2d \dh remaining/);
      expect(formatTimeLeft(new Date(Date.now() + 5 * 3600000).toISOString())).toMatch(/^[45]h remaining$/);
      expect(formatTimeLeft(new Date(Date.now() + 20 * 60000).toISOString())).toBe('Less than 1h');
    });

    it('renders nothing when empty and renders queued and ready patrons when populated', async () => {
      const handle = await renderClient(<ReservationQueuePanel queue={[]} />);
      expect(handle.container.firstChild).toBeNull();

      const queue: ReservationQueueEntry[] = [
        makeQueueEntry({
          id: 'r1',
          status: 'READY',
          queue_position: 1,
          hold_expires_at: new Date(Date.now() + 26 * 3600000).toISOString(),
          profiles: { full_name: 'Maria Clara', student_id: 'S1', avatar_url: null } as unknown as ReservationQueueEntry['profiles'],
        }),
        makeQueueEntry({
          id: 'r2',
          status: 'ACTIVE',
          queue_position: 2,
          hold_expires_at: null,
          profiles: [{ full_name: 'Jose Rizal', student_id: 'S2', avatar_url: 'https://example.com/jr.png' }] as unknown as ReservationQueueEntry['profiles'],
        }),
      ];

      await handle.rerender(<ReservationQueuePanel queue={queue} />);
      expect(handle.container).toHaveTextContent('Queue');
      expect(handle.container).toHaveTextContent('2');
      expect(handle.container).toHaveTextContent('Maria Clara');
      expect(handle.container).toHaveTextContent('Position 1');
      expect(handle.container).toHaveTextContent('Ready');
      expect(handle.container).toHaveTextContent('Jose Rizal');
      expect(handle.container).toHaveTextContent('Position 2');
      expect(handle.container).toHaveTextContent('Waiting');
      // Without onCancelled (read-only views) there is no Cancel button.
      expect(handle.container.querySelector('button[aria-label^="Cancel reservation"]')).toBeNull();
    });

    it('lets staff cancel a reservation with a required reason, then refreshes the queue', async () => {
      const onCancelled = vi.fn();
      const queue: ReservationQueueEntry[] = [
        makeQueueEntry({
          id: 'res-ready',
          status: 'READY',
          queue_position: 1,
          hold_expires_at: new Date(Date.now() + 26 * 3600000).toISOString(),
          profiles: { full_name: 'Maria Clara', student_id: 'S1', avatar_url: null } as unknown as ReservationQueueEntry['profiles'],
        }),
      ];
      const handle = await renderClient(<ReservationQueuePanel queue={queue} onCancelled={onCancelled} />);

      await clickElement(handle.container.querySelector('button[aria-label="Cancel reservation for Maria Clara"]'));
      const dialog = document.body.querySelector('[role="dialog"]')!;
      expect(dialog).toHaveTextContent('Cancel Reservation');
      expect(dialog).toHaveTextContent('Maria Clara will be notified with your reason.');
      expect(dialog).toHaveTextContent('The held copy goes to the next student in line, or back to the shelf.');

      // A too-short reason is stopped before calling the server.
      const reason = dialog.querySelector('textarea') as HTMLTextAreaElement;
      await typeIntoInput(reason, 'no');
      await clickElement(findButtonByText(dialog, 'Cancel Reservation'));
      expect(dialog.querySelector('[role="alert"]')).toHaveTextContent('Give a reason of at least 5 characters.');
      expect(mockStaffCancelReservation).not.toHaveBeenCalled();

      // A server refusal stays in the dialog.
      mockStaffCancelReservation.mockResolvedValueOnce({ success: false, error: 'Access denied: Missing required permission.' });
      await typeIntoInput(reason, '  Being read inside the library  ');
      await clickElement(findButtonByText(dialog, 'Cancel Reservation'));
      expect(mockStaffCancelReservation).toHaveBeenCalledWith({ reservationId: 'res-ready', reason: 'Being read inside the library' });
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent('Access denied: Missing required permission.');
      expect(onCancelled).not.toHaveBeenCalled();

      mockStaffCancelReservation.mockResolvedValueOnce({ success: true, data: { success: true } });
      await clickElement(findButtonByText(document.body.querySelector('[role="dialog"]')!, 'Cancel Reservation'));
      expect(mockToastSuccess).toHaveBeenCalledWith('Reservation cancelled', { description: 'The student has been notified.' });
      expect(onCancelled).toHaveBeenCalledTimes(1);
      expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    });
  });

  describe('QRPrinterModal', () => {
    it('opens dialog, generates QR code via qrcode.toDataURL, and invokes print without mutating body or reloading', async () => {
      const printSpy = vi.fn();
      const reloadSpy = vi.fn();
      vi.stubGlobal('print', printSpy);
      const originalLocation = window.location;
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...originalLocation, reload: reloadSpy },
      });

      try {
        const { container } = await renderClient(
          <QRPrinterModal qrString="QR-COPY-99" bookTitle="Refactoring" />
        );

        await clickElement(findButtonByText(container, 'Print QR'));
        await flushPromises();

        expect(mockQRToDataURL).toHaveBeenCalledWith('QR-COPY-99', { width: 128, margin: 1 });
        expect(document.body).toHaveTextContent('Print QR Label');
        expect(document.body).toHaveTextContent('Print one QR label for this copy.');
        expect(document.body).toHaveTextContent('Refactoring');
        expect(document.body).toHaveTextContent('QR-COPY-99');
        const img = document.body.querySelector('img[alt="QR Code for Refactoring"]') as HTMLImageElement;
        expect(img).toHaveAttribute('src', 'data:image/png;base64,MOCK_QR');

        await clickElement(findButtonByText(document.body, 'Print Label'));
        expect(printSpy).toHaveBeenCalledTimes(1);
        expect(reloadSpy).not.toHaveBeenCalled();
        expect(document.body.querySelector('[role="dialog"]')).toBeInTheDocument();
        expect(document.body.querySelector('[data-qr-print-sheet="true"]')).toBeInTheDocument();
      } finally {
        const origRemoveChild = document.body.removeChild.bind(document.body);
        vi.spyOn(document.body, 'removeChild').mockImplementation(<T extends Node>(child: T): T => {
          return child.parentNode === document.body ? origRemoveChild(child) : child;
        });
        cleanupClients();
        document.body.innerHTML = '';
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: originalLocation,
        });
      }
    });

    it('prints a sheet with one label per copy, including accession numbers (P5-INV-013)', async () => {
      const printSpy = vi.fn();
      vi.stubGlobal('print', printSpy);
      const { container } = await renderClient(
        <QRPrinterModal
          bookTitle="Clean Code"
          triggerLabel="Print all QR"
          labels={[{ qrString: 'QR-1', accessionNumber: 'ACC-00001' }, { qrString: 'QR-2', accessionNumber: 'ACC-00002' }]}
        />
      );
      await clickElement(findButtonByText(container, 'Print all QR'));
      await flushPromises();
      expect(mockQRToDataURL).toHaveBeenCalledWith('QR-1', { width: 128, margin: 1 });
      expect(mockQRToDataURL).toHaveBeenCalledWith('QR-2', { width: 128, margin: 1 });
      expect(document.body).toHaveTextContent('Print 2 QR Labels');
      expect(document.body.querySelector('img[alt="QR Code for Clean Code (QR-2)"]')).toBeInTheDocument();
      const sheet = document.body.querySelector('[data-qr-print-sheet="true"]')!;
      expect(sheet.querySelectorAll('img')).toHaveLength(2);
      expect(sheet).toHaveTextContent('ACC-00001');
      expect(sheet).toHaveTextContent('ACC-00002');
      await clickElement(findButtonByText(document.body, 'Print Labels'));
      expect(printSpy).toHaveBeenCalledTimes(1);
      cleanupClients();
      document.body.innerHTML = '';
    });

    it('closes modal when Cancel is clicked', async () => {
      const { container } = await renderClient(
        <QRPrinterModal qrString="QR-COPY-11" bookTitle="Clean Code" />
      );
      await clickElement(findButtonByText(container, 'Print QR'));
      await flushPromises();
      expect(document.body.querySelector('[role="dialog"]')).toBeInTheDocument();

      await clickElement(findButtonByText(document.body, 'Cancel'));
      await flushPromises();
      expect(document.body.querySelector('[role="dialog"]')).not.toBeInTheDocument();
    });
  });

  describe('Catalog Add Components (ISBNLookupBar, CoverUploader, BookDetailsForm)', () => {
    it('ISBNLookupBar sanitizes ISBN input, manages disabled/loading state, and triggers onFetchData', async () => {
      const onIsbnChange = vi.fn();
      const onFetchData = vi.fn();

      const handle = await renderClient(
        <ISBNLookupBar
          isbn=""
          onIsbnChange={onIsbnChange}
          onFetchData={onFetchData}
          isbnLoading={false}
        />
      );

      const input = handle.container.querySelector('input') as HTMLInputElement;
      const fetchBtn = findButtonByText(handle.container, 'Get Details')!;
      expect(fetchBtn).toBeDisabled();

      // Enter key when empty does not trigger fetch
      await pressKey(input, 'Enter');
      expect(onFetchData).not.toHaveBeenCalled();

      await typeIntoInput(input, '978-013-235088x');
      expect(onIsbnChange).toHaveBeenCalledWith('978013235088X');

      await handle.rerender(
        <ISBNLookupBar
          isbn="978013235088X"
          onIsbnChange={onIsbnChange}
          onFetchData={onFetchData}
          isbnLoading={false}
        />
      );
      const enabledBtn = findButtonByText(handle.container, 'Get Details')!;
      expect(enabledBtn).not.toBeDisabled();
      await clickElement(enabledBtn);
      expect(onFetchData).toHaveBeenCalledTimes(1);

      // Enter key with valid ISBN triggers fetch; non-Enter does not
      const activeInput = handle.container.querySelector('input') as HTMLInputElement;
      await pressKey(activeInput, 'Tab');
      expect(onFetchData).toHaveBeenCalledTimes(1);
      await pressKey(activeInput, 'Enter');
      expect(onFetchData).toHaveBeenCalledTimes(2);

      await handle.rerender(
        <ISBNLookupBar
          isbn="978013235088X"
          onIsbnChange={onIsbnChange}
          onFetchData={onFetchData}
          isbnLoading={true}
        />
      );
      const loadingBtn = findButtonByText(handle.container, 'Searching...')!;
      expect(loadingBtn).toBeDisabled();

      // Enter key while loading is ignored
      await pressKey(handle.container.querySelector('input')!, 'Enter');
      expect(onFetchData).toHaveBeenCalledTimes(2);
    });

    it('CoverUploader displays preview URLs, handles image errors & buttons, and invokes onCoverSelected when file is chosen', async () => {
      const onCoverSelected = vi.fn();
      const handle = await renderClient(
        <CoverUploader coverPreviewUrl={null} coverUrl="" onCoverSelected={onCoverSelected} />
      );

      let img = handle.container.querySelector('img[alt="Preview"]') as HTMLImageElement;
      expect(img).toHaveAttribute('src', '/images/default-book-cover.webp');
      expect(handle.container).toHaveTextContent('Upload Image');

      await handle.rerender(
        <CoverUploader
          coverPreviewUrl="blob:preview-1"
          coverUrl="https://example.com/old.jpg"
          onCoverSelected={onCoverSelected}
        />
      );
      img = handle.container.querySelector('img[alt="Preview"]') as HTMLImageElement;
      expect(img).toHaveAttribute('src', 'blob:preview-1');
      expect(handle.container).toHaveTextContent('Change Image');

      // Image load error falls back to default cover
      await act(async () => {
        img.dispatchEvent(new Event('error'));
      });
      expect(handle.container.querySelector('img[alt="Preview"]')).toHaveAttribute('src', '/images/default-book-cover.webp');

      // Clicking overlay button and "Upload File" button both forward click to #file-upload
      const fileInput = handle.container.querySelector('#file-upload') as HTMLInputElement;
      const inputClickSpy = vi.spyOn(fileInput, 'click').mockImplementation(() => {});
      await clickElement(findButtonByText(handle.container, 'Change Image'));
      await clickElement(findButtonByText(handle.container, 'Upload File'));
      expect(inputClickSpy).toHaveBeenCalledTimes(2);

      // Empty files change does not invoke callback
      await act(async () => {
        Object.defineProperty(fileInput, 'files', { value: [], configurable: true });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(onCoverSelected).not.toHaveBeenCalled();

      const file = new File(['img-bytes'], 'cover.png', { type: 'image/png' });
      await act(async () => {
        Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(onCoverSelected).toHaveBeenCalledWith(file);
    });

    it('BookDetailsForm updates all fields, sanitizes ISBN, and selects category', async () => {
      const updates: Array<Record<string, unknown>> = [];
      function FormHarness() {
        const [formData, setFormData] = React.useState({
          title: '',
          author: '',
          categoryId: '',
          section: '',
          location: '',
          copies: 1,
          tags: '',
          dewey_decimal: '',
          isbn: '',
          description: '',
          published_year: '',
          edition: '',
          publisher: '',
          author_number: '',
          copyright_text: '', is_fiction: false,
        });
        return (
          <BookDetailsForm
            formData={formData}
            categories={[
              { id: 'cat-1', name: 'Computer Science' },
              { id: 'cat-2', name: 'Mathematics' },
            ]}
            onUpdate={(u) => {
              updates.push(u);
              setFormData((prev) => ({ ...prev, ...u }));
            }}
          />
        );
      }

      const { container } = await renderClient(<FormHarness />);

      const titleInput = container.querySelector('input[placeholder="e.g. Clean Code"]') as HTMLInputElement;
      const authorInput = container.querySelector('input[placeholder="e.g. Robert C. Martin"]') as HTMLInputElement;
      const publishedYearInput = container.querySelector('input[placeholder="When available from the ISBN lookup"]') as HTMLInputElement;
      const descriptionInput = container.querySelector('textarea[placeholder="Book summary or description"]') as HTMLTextAreaElement;
      const ddcInput = container.querySelector('input[placeholder="e.g. 621.389"]') as HTMLInputElement;
      const isbnInput = container.querySelector('input[placeholder="9780132350884"]') as HTMLInputElement;
      const tagsInput = container.querySelector('input[placeholder="Programming, Best Practices, Engineering"]') as HTMLInputElement;
      const sectionInput = container.querySelector('input[placeholder="e.g. Reference"]') as HTMLInputElement;
      const locationInput = container.querySelector('input[placeholder="e.g. Shelf A-5"]') as HTMLInputElement;
      const copiesInput = container.querySelector('input[max="100"]') as HTMLInputElement;

      await typeIntoInput(titleInput, 'Domain-Driven Design');
      await typeIntoInput(authorInput, 'Eric Evans');
      await typeIntoInput(publishedYearInput, '2003');
      await typeIntoInput(descriptionInput, 'Tackling complexity in the heart of software.');
      await typeIntoInput(ddcInput, '005.12');
      await typeIntoInput(isbnInput, '978-0321125215x');
      await typeIntoInput(tagsInput, 'DDD, Architecture');
      await typeIntoInput(sectionInput, 'Engineering');
      await typeIntoInput(locationInput, 'Row 4');
      await typeIntoInput(copiesInput, '5');
      const byLabel = (label: string) => Array.from(container.querySelectorAll('input')).find((control) =>
        Array.from(control.labels ?? []).some((item) => item.textContent === label));
      await typeIntoInput(byLabel('Edition or volume')!, 'Vol 1');
      await typeIntoInput(byLabel('Publisher')!, 'Addison-Wesley');
      await typeIntoInput(byLabel('Author number')!, 'Ev15d');
      await typeIntoInput(byLabel('Copyright (if not a single year)')!, '1998-99');
      expect(updates).toContainEqual({ edition: 'Vol 1' });
      expect(updates).toContainEqual({ publisher: 'Addison-Wesley' });
      expect(updates).toContainEqual({ author_number: 'Ev15d' });
      expect(updates).toContainEqual({ copyright_text: '1998-99' });

      const categoryTrigger = container.querySelector('[role="combobox"]');
      await selectRadixOption(categoryTrigger, 'Mathematics');

      expect(updates).toContainEqual({ title: 'Domain-Driven Design' });
      expect(updates).toContainEqual({ author: 'Eric Evans' });
      expect(updates).toContainEqual({ published_year: '2003' });
      expect(updates).toContainEqual({ description: 'Tackling complexity in the heart of software.' });
      expect(updates).toContainEqual({ dewey_decimal: '005.12' });
      expect(updates).toContainEqual({ isbn: '9780321125215X' });
      expect(updates).toContainEqual({ tags: 'DDD, Architecture' });
      expect(updates).toContainEqual({ section: 'Engineering' });
      expect(updates).toContainEqual({ location: 'Row 4' });
      expect(updates).toContainEqual({ copies: 5 });
      expect(updates).toContainEqual({ categoryId: 'cat-2' });
    });
  });

  describe('AddBookClient', () => {
    it('marks required fields invalid when an empty book is submitted', async () => {
      const { container } = await renderClient(<AddBookClient />);
      const form = container.querySelector('form')!;
      await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
      expect(container.querySelector('input[placeholder="e.g. Clean Code"]')).toHaveAttribute('aria-invalid', 'true');
      expect(container.querySelector('input[placeholder="e.g. Robert C. Martin"]')).toHaveAttribute('aria-invalid', 'true');
    });

    it('says what is missing and goes to the first field to correct', async () => {
      const { container } = await renderClient(<AddBookClient />);
      const field = (placeholder: string) => container.querySelector(`input[placeholder="${placeholder}"]`) as HTMLInputElement;
      const alerts = () => [...container.querySelectorAll('form [role="alert"]')].map((alert) => alert.textContent);
      expect(container).toHaveTextContent('Fields marked * are required.');
      expect(alerts()).toEqual([]);

      await submitForm(container.querySelector('form'));
      expect(mockCreateBook).not.toHaveBeenCalled();
      expect(alerts().slice(0, 2)).toEqual(['Enter the book title.', 'Enter the author.']);
      expect(document.activeElement).toBe(field('e.g. Clean Code'));

      await typeIntoInput(field('e.g. Clean Code'), 'SICP');
      expect(alerts()[0]).toBe('Enter the author.');
      await submitForm(container.querySelector('form'));
      expect(document.activeElement).toBe(field('e.g. Robert C. Martin'));

      // Numbers out of range are explained too.
      await typeIntoInput(field('e.g. Robert C. Martin'), 'Abelson');
      await typeIntoInput(field('When available from the ISBN lookup'), '12');
      const copies = container.querySelector('input[max="100"]') as HTMLInputElement;
      await typeIntoInput(copies, '0');
      await submitForm(container.querySelector('form'));
      expect(alerts()).toEqual([`Enter a year from 1000 to ${new Date().getFullYear() + 1}.`, 'Enter 1 to 100 copies.']);
      expect(document.activeElement).toBe(field('When available from the ISBN lookup'));
      expect(mockCreateBook).not.toHaveBeenCalled();
    });

    it('matches categories on ISBN lookup, handles lookup exceptions/stale requests, and uploads HTTP cover URLs', async () => {
      mockFetchISBNDetails.mockResolvedValueOnce({
        success: true,
        book: {
          isbn: '9780134494166',
          title: 'Clean Architecture',
          author: 'Robert C. Martin',
          cover_url: 'https://covers.example.com/clean.jpg',
          tags: ['Computer Science / Software Engineering'],
          description: 'Architecture guide',
          published_year: 2017,
          dewey_decimal: '005.1',
        },
      });
      const fetchSpy = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ cover_url: '/storage/clean.webp' }), { status: 200 })
      );
      vi.stubGlobal('fetch', fetchSpy);
      mockCreateBook.mockResolvedValueOnce({ success: true });

      const { container } = await renderClient(<AddBookClient />);
      await flushPromises();

      const isbnInput = container.querySelector('input[placeholder="Enter ISBN-10 or ISBN-13"]') as HTMLInputElement;
      await typeIntoInput(isbnInput, '9780134494166');
      await clickElement(findButtonByText(container, 'Get Details'));
      await flushPromises();

      expect(mockToastSuccess).toHaveBeenCalledWith('Book details retrieved. Review them before saving.');
      expect(container).toHaveTextContent('Computer Science');

      // Submit uploads external cover URL via /api/upload before calling createBook
      await submitForm(container.querySelector('form'));
      await flushPromises();

      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/upload',
        expect.objectContaining({ method: 'POST', body: expect.any(FormData) })
      );
      expect(mockCreateBook).toHaveBeenCalledWith({
        bookData: expect.objectContaining({
          title: 'Clean Architecture',
          category_id: 'cat-1',
          cover_url: '/storage/clean.webp',
        }),
        copiesCount: 1,
      });
      expect(mockRouterPush).toHaveBeenCalledWith('/inventory');

      // Lookup rejection displays error toast; stale lookup ignored when ISBN changes mid-flight
      mockFetchISBNDetails.mockRejectedValueOnce(new Error('API timeout'));
      await clickElement(findButtonByText(container, 'Get Details'));
      await flushPromises();
      expect(mockToastError).toHaveBeenCalledWith(
        'Could not retrieve book details. Retry or enter them manually.'
      );

      let resolveStale!: (val: unknown) => void;
      mockFetchISBNDetails.mockImplementationOnce(
        () => new Promise((resolve) => { resolveStale = resolve; })
      );
      await clickElement(findButtonByText(container, 'Get Details'));
      await typeIntoInput(isbnInput, '9780132350884');
      await act(async () => {
        resolveStale({
          success: true,
          book: {
            isbn: '000',
            title: 'Stale Title',
            author: 'Stale Author',
            cover_url: '',
            tags: [],
            description: '',
            published_year: null,
            dewey_decimal: '',
          },
        });
      });
      expect((container.querySelector('input[placeholder="e.g. Clean Code"]') as HTMLInputElement).value).toBe('Clean Architecture');
    });

    it('compresses and uploads selected cover file, handles upload/create errors, and survives category load failure', async () => {
      const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      mockGetCategories.mockRejectedValueOnce(new Error('DB offline'));
      const createObjectURLSpy = vi.fn(() => 'blob:local-cover');
      const revokeObjectURLSpy = vi.fn();
      vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: createObjectURLSpy, revokeObjectURL: revokeObjectURLSpy }));

      class MockImage {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        width = 800;
        height = 1200;
        set src(_v: string) {
          queueMicrotask(() => this.onload?.());
        }
      }
      vi.stubGlobal('Image', MockImage);

      const mockCtx = {
        imageSmoothingEnabled: false,
        imageSmoothingQuality: 'low',
        drawImage: vi.fn(),
      };
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
        mockCtx as unknown as CanvasRenderingContext2D
      );
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
        cb(new Blob(['webp-bytes'], { type: 'image/webp' }));
      });

      const fetchSpy = vi
        .fn()
        .mockResolvedValueOnce(new Response('Payload Too Large', { status: 413 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Invalid image' }), { status: 400 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ cover_url: '/storage/uploaded.webp' }), { status: 200 }));
      vi.stubGlobal('fetch', fetchSpy);

      const handle = await renderClient(<AddBookClient />);
      await flushPromises();

      const titleInput = handle.container.querySelector('input[placeholder="e.g. Clean Code"]') as HTMLInputElement;
      const authorInput = handle.container.querySelector('input[placeholder="e.g. Robert C. Martin"]') as HTMLInputElement;
      const sectionInput = handle.container.querySelector('input[placeholder="e.g. Reference"]') as HTMLInputElement;
      const locationInput = handle.container.querySelector('input[placeholder="e.g. Shelf A-5"]') as HTMLInputElement;
      await typeIntoInput(titleInput, 'SICP');
      await typeIntoInput(authorInput, 'Abelson & Sussman');
      await typeIntoInput(sectionInput, 'CS');
      await typeIntoInput(locationInput, 'Shelf B');

      // Select local cover file
      const fileInput = handle.container.querySelector('#file-upload') as HTMLInputElement;
      const coverFile = new File(['raw-png'], 'sicp.png', { type: 'image/png' });
      await act(async () => {
        Object.defineProperty(fileInput, 'files', { value: [coverFile], configurable: true });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await flushPromises();
      expect(createObjectURLSpy).toHaveBeenCalledWith(coverFile);

      // 413 invalid JSON error
      await submitForm(handle.container.querySelector('form'));
      await flushPromises(20);
      expect(mockToastError).toHaveBeenCalledWith(
        'Image is too large. Even after compression, it exceeds the 5MB server limit.'
      );

      // 400 JSON error
      await submitForm(handle.container.querySelector('form'));
      await flushPromises(20);
      expect(mockToastError).toHaveBeenCalledWith('Invalid image');

      // Upload succeeds, createBook returns { success: false }
      mockCreateBook.mockResolvedValueOnce({ success: false, error: 'Duplicate catalog entry' });
      await submitForm(handle.container.querySelector('form'));
      await flushPromises(20);
      expect(mockToastError).toHaveBeenCalledWith('Duplicate catalog entry');
      expect(mockRouterPush).not.toHaveBeenCalled();

      handle.unmount();
      expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:local-cover');
      consoleErrSpy.mockRestore();
    });
  });

  describe('AdminManagementContent', () => {
    it('fetches copies and queue when initialCopies omitted, paginates, filters status, and renders reserved patron', async () => {
      const book = makeBook({ total_copies: 4, available_copies: 2 });
      const copies: BookCopyWithReservation[] = [
        makeCopy({ id: 'c-1', qr_string: 'QR-001', accession_number: 'ACC-001', status: 'AVAILABLE' }),
        makeCopy({
          id: 'c-2',
          qr_string: 'QR-002',
          accession_number: 'ACC-002',
          status: 'RESERVED',
          reservation: {
            id: 'r-1',
            status: 'READY',
            queue_position: 1,
            hold_expires_at: new Date(Date.now() + 25 * 3600000).toISOString(),
            profiles: { id: 'u-1', full_name: 'Noli Student', email: 'n@sti.edu', student_id: '2024-1' },
          },
        }),
        makeCopy({ id: 'c-3', qr_string: 'QR-003', accession_number: 'ACC-003', status: 'BORROWED' }),
        makeCopy({ id: 'c-4', qr_string: 'QR-004', accession_number: 'ACC-004', status: 'MAINTENANCE' }),
      ];
      const queue = [makeQueueEntry()];

      mockGetBookAdminDetails.mockResolvedValue({ book, copies, queue });

      const { container } = await renderClient(
        <AdminManagementContent initialBook={book} onClose={vi.fn()} />
      );
      await flushPromises();

      expect(mockGetBookAdminDetails).toHaveBeenCalledWith('book-1');
      expect(container).toHaveTextContent('QR-001');
      expect(container).toHaveTextContent('Reserved by Noli Student');
      expect(container).toHaveTextContent('QR-003');
      expect(container).not.toHaveTextContent('QR-004'); // Page 2

      // Paginate to page 2
      const nextBtn = container.querySelector('button[aria-label="Next page"]') as HTMLButtonElement;
      await clickElement(nextBtn);
      expect(container).toHaveTextContent('QR-004');

      // Filter copies by LOST -> empty state
      const comboboxes = Array.from(container.querySelectorAll('[role="combobox"]'));
      const filterTrigger = comboboxes[0]; // Only ALL status filter since copy-4 is MAINTENANCE (editable)
      await selectRadixOption(filterTrigger, 'Lost');
      expect(container).toHaveTextContent('No matching copies');
    });

    it('validates published year, saves metadata edits, adds copies, changes copy status, and archives/restores', async () => {
      const book = makeBook({ is_active: true });
      const copies = [makeCopy({ id: 'c-1', status: 'AVAILABLE', qr_string: 'QR-101' })];
      const onClose = vi.fn();

      mockGetBookAdminDetails.mockResolvedValue({ book, copies, queue: [] });
      mockUpdateBook.mockResolvedValue({ success: true });
      mockAddBookCopies.mockResolvedValue({ success: true });
      mockUpdateBookCopyStatus.mockResolvedValue({ success: true });
      mockSoftDeleteBook.mockResolvedValue({ success: true });
      mockRestoreBook.mockResolvedValue({ success: true });

      const handle = await renderClient(
        <AdminManagementContent
          initialBook={book}
          initialCopies={copies}
          initialQueue={[]}
          onClose={onClose}
        />
      );
      await flushPromises();

      // Open Edit Form
      await pressKey(handle.container.querySelector('[role="tab"][id$="-trigger-book"]'), 'Enter');
      const editBtn = findButtonByText(handle.container, 'Edit book information');
      expect(editBtn).toBeVisible();
      expect(mockGetCategories).not.toHaveBeenCalled();
      await clickElement(editBtn);
      expect(mockGetCategories).toHaveBeenCalledTimes(1);
      expect(handle.container.querySelector('h3')).toHaveTextContent('Edit book information');
      const bookForm = handle.container.querySelector('form[aria-label="Edit book information"]')!;
      expect(bookForm).toBeVisible();
      expect(Array.from(bookForm.querySelectorAll('button')).filter((button) => button.textContent?.trim() === 'Cancel')).toHaveLength(1);
      expect(findButtonByText(bookForm, 'Save Changes')).toHaveAttribute('type', 'submit');

      // Invalid year triggers toast error
      const yearInput = handle.container.querySelector('input[type="number"]') as HTMLInputElement;
      await typeIntoInput(yearInput, '999');
      await clickElement(findButtonByText(handle.container, 'Save Changes'));
      expect(mockToastError).toHaveBeenCalledWith(expect.stringContaining('Published year must be between'));
      expect(bookForm.querySelector('[role="alert"]')).toHaveTextContent('Published year must be between');
      expect(yearInput).toHaveValue(999);
      expect(mockUpdateBook).not.toHaveBeenCalled();

      // Fix year and title, then save
      await typeIntoInput(yearInput, '2020');
      const titleInput = handle.container.querySelector('input[value="Clean Architecture"]') as HTMLInputElement;
      await typeIntoInput(titleInput, 'Clean Architecture 2nd Ed');
      await clickElement(findButtonByText(handle.container, 'Save Changes'));
      await flushPromises();

      expect(mockUpdateBook).toHaveBeenCalledWith({
        id: 'book-1',
        bookData: expect.objectContaining({
          title: 'Clean Architecture 2nd Ed',
          published_year: 2020,
        }),
      });
      expect(mockToastSuccess).toHaveBeenCalledWith('Book information saved');

      // Add copies
      await pressKey(handle.container.querySelector('[role="tab"][id$="-trigger-copies"]'), 'Enter');
      await clickElement(findButtonByText(handle.container, 'Add Copies'));
      const addCopiesInput = handle.container.querySelector('input[type="number"]') as HTMLInputElement;
      await typeIntoInput(addCopiesInput, '2');
      await clickElement(findButtonByText(handle.container, 'Add 2 copies'));
      await flushPromises();
      expect(mockAddBookCopies).toHaveBeenCalledWith({ bookId: 'book-1', copiesCount: 2 });
      expect(mockToastSuccess).toHaveBeenCalledWith('Successfully added 2 copies');

      // Update copy status via Select
      await clickElement(handle.container.querySelector('button[aria-label^="Copy actions for "]'));
      const copyTrigger = handle.container.querySelector('[aria-label^="Copy status for "]');
      await selectRadixOption(copyTrigger, 'Maintenance');
      await flushPromises();
      expect(mockUpdateBookCopyStatus).toHaveBeenCalledWith({ id: 'c-1', status: 'MAINTENANCE' });
      expect(mockToastSuccess).toHaveBeenCalledWith('Status updated');

      // Archive flow
      await pressKey(handle.container.querySelector('[role="tab"][id$="-trigger-book"]'), 'Enter');
      await clickElement(findButtonByText(handle.container, 'Edit book information'));
      await clickElement(findButtonByText(handle.container, 'Archive book'));
      expect(handle.container).toHaveTextContent('Archive this book?');
      await clickElement(findButtonByText(handle.container, 'Yes, archive'));
      await flushPromises();
      expect(mockSoftDeleteBook).toHaveBeenCalledWith('book-1');
      expect(onClose).toHaveBeenCalledTimes(1);

      // Restore flow for archived book
      const archivedBook = makeBook({ is_active: false });
      await handle.rerender(
        <AdminManagementContent
          initialBook={archivedBook}
          initialCopies={copies}
          initialQueue={[]}
          onClose={onClose}
          canManage={true}
        />
      );
      await clickElement(findButtonByText(handle.container, 'Cancel'));
      expect(handle.container).toHaveTextContent('Archived');
      await clickElement(findButtonByText(handle.container, 'Edit book information'));
      await clickElement(findButtonByText(handle.container, 'Restore book'));
      await flushPromises();
      expect(mockRestoreBook).toHaveBeenCalledWith('book-1');
      expect(mockToastSuccess).toHaveBeenCalledWith('Book restored');
    });

    describe('cover and ISBN of a saved title', () => {
      // The browser parts that shrink a picture.
      beforeEach(() => {
        vi.stubGlobal('Image', class {
          onload: (() => void) | null = null;
          width = 800;
          height = 1200;
          set src(_value: string) { queueMicrotask(() => this.onload?.()); }
        });
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
        vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['webp'], { type: 'image/webp' })));
      });
      afterEach(() => { vi.restoreAllMocks(); });

      async function openEdit(book: ReturnType<typeof makeBook>) {
        mockGetBookAdminDetails.mockResolvedValue({ book, copies: [], queue: [] });
        mockUpdateBook.mockResolvedValue({ success: true });
        const { container } = await renderClient(<AdminManagementContent initialBook={book} initialCopies={[]} initialQueue={[]} onClose={vi.fn()} />);
        await flushPromises();
        await pressKey(container.querySelector('[role="tab"][id$="-trigger-book"]'), 'Enter');
        await clickElement(findButtonByText(container, 'Edit book information'));
        return container;
      }
      async function pick(container: HTMLElement, file: File) {
        const input = container.querySelector('input[aria-label="Cover image"]')!;
        await act(async () => {
          Object.defineProperty(input, 'files', { value: [file], configurable: true });
          input.dispatchEvent(new Event('change', { bubbles: true }));
        });
      }
      const save = async (container: HTMLElement) => { await clickElement(findButtonByText(container, 'Save Changes')); await flushPromises(50); };

      it('uploads a picked image once, even when saving has to be tried again', async () => {
        const fetchSpy = vi.fn(async () => Response.json({ cover_url: 'https://cdn.test/new.webp' }));
        vi.stubGlobal('fetch', fetchSpy);
        const container = await openEdit(makeBook({ cover_url: undefined }));
        await pick(container, new File(['img'], 'front.jpg', { type: 'image/jpeg' }));
        expect(container).toHaveTextContent('front.jpg will be saved as the cover.');
        mockUpdateBook.mockResolvedValueOnce({ success: false, error: 'Database down' });
        await save(container);
        expect(container.querySelector('[role="alert"]')).toHaveTextContent('Database down');
        await save(container);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(fetchSpy).toHaveBeenCalledWith('/api/upload', expect.objectContaining({ method: 'POST' }));
        expect(mockUpdateBook).toHaveBeenLastCalledWith({ id: 'book-1', bookData: expect.objectContaining({ cover_url: 'https://cdn.test/new.webp' }) });
      });

      it('keeps the title unchanged when the upload fails or the file is not an image', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Storage is full' }, { status: 500 })));
        const container = await openEdit(makeBook({ cover_url: undefined }));
        await pick(container, new File(['%PDF'], 'scan.pdf', { type: 'application/pdf' }));
        expect(container.querySelector('[role="alert"]')).toHaveTextContent('Unsupported file type');
        await pick(container, new File(['img'], 'front.jpg', { type: 'image/jpeg' }));
        await save(container);
        expect(container.querySelector('[role="alert"]')).toHaveTextContent('Storage is full');
        expect(mockUpdateBook).not.toHaveBeenCalled();
      });

      it('removes a cover, and adds a missing ISBN after checking it', async () => {
        const container = await openEdit(makeBook({ cover_url: 'https://cdn.test/old.webp', isbn: undefined }));
        await clickElement(findButtonByText(container, 'Remove cover'));
        expect(container).toHaveTextContent('The cover will be removed when you save.');
        const isbn = container.querySelector<HTMLInputElement>('input[placeholder="Not recorded"]')!;
        await typeIntoInput(isbn, '9780132350885');
        await save(container);
        expect(container.querySelector('[role="alert"]')).toHaveTextContent('This ISBN is not valid');
        expect(mockUpdateBook).not.toHaveBeenCalled();
        await typeIntoInput(isbn, '978-0132350884');
        await save(container);
        expect(mockUpdateBook).toHaveBeenCalledWith({ id: 'book-1', bookData: expect.objectContaining({ cover_url: null, isbn: '9780132350884' }) });
      });

      it('does not let a recorded ISBN be changed', async () => {
        const container = await openEdit(makeBook({ isbn: '9780134494166' }));
        expect(container.querySelector('input[placeholder="Not recorded"]')).toHaveAttribute('readonly');
      });
    });

    it('says so when the copies cannot be loaded, instead of loading forever', async () => {
      mockGetBookAdminDetails.mockRejectedValueOnce(new Error('offline'));
      const { container } = await renderClient(<AdminManagementContent initialBook={makeBook()} onClose={vi.fn()} />);
      await flushPromises();
      expect(mockToastError).toHaveBeenCalledWith(expect.stringContaining('Could not load the latest copies'));
      expect(container.querySelector('[aria-busy="true"]')).toBeNull();
      expect(container).toHaveTextContent('No matching copies');
    });

    it('explains why a book could not be archived and keeps it open', async () => {
      const onClose = vi.fn();
      mockSoftDeleteBook.mockResolvedValueOnce({ success: false, error: 'A copy is still borrowed.' });
      const { container } = await renderClient(<AdminManagementContent initialBook={makeBook({ is_active: true })} initialCopies={[]} initialQueue={[]} onClose={onClose} />);
      await pressKey(container.querySelector('[role="tab"][id$="-trigger-book"]'), 'Enter');
      await clickElement(findButtonByText(container, 'Edit book information'));
      await clickElement(findButtonByText(container, 'Archive book'));
      await clickElement(findButtonByText(container, 'Yes, archive'));
      await flushPromises();
      expect(mockToastError).toHaveBeenCalledWith('A copy is still borrowed.');
      expect(onClose).not.toHaveBeenCalled();
    });

    it('keeps the keyboard at the archive question and returns there after Keep book or a refusal', async () => {
      mockSoftDeleteBook.mockResolvedValueOnce({ success: false, error: 'A copy is still borrowed.' });
      const { container } = await renderClient(<AdminManagementContent initialBook={makeBook({ is_active: true })} initialCopies={[]} initialQueue={[]} onClose={vi.fn()} />);
      await pressKey(container.querySelector('[role="tab"][id$="-trigger-book"]'), 'Enter');
      await clickElement(findButtonByText(container, 'Edit book information'));
      const press = async (label: string) => {
        const control = findButtonByText(container, label)!;
        control.focus();
        await clickElement(control);
        await flushPromises();
      };
      for (const answer of ['Keep book', 'Yes, archive']) {
        await press('Archive book');
        expect(document.activeElement).toHaveTextContent('Archive this book?');
        await press(answer);
        expect(container).not.toHaveTextContent('Archive this book?');
        expect(document.activeElement).toBe(findButtonByText(container, 'Archive book')!.parentElement);
      }
      expect(mockSoftDeleteBook).toHaveBeenCalledTimes(1);
      expect(mockToastError).toHaveBeenCalledWith('A copy is still borrowed.');
    });

    it('hides management controls when canManage is false', async () => {
      const book = makeBook();
      const copies = [makeCopy()];
      const { container } = await renderClient(
        <AdminManagementContent
          initialBook={book}
          initialCopies={copies}
          initialQueue={[]}
          onClose={vi.fn()}
          canManage={false}
        />
      );
      await flushPromises();

      expect(findButtonByText(container, 'Add Copies')).toBeUndefined();
      // Only the copyFilter combobox is rendered; copy status renders as static Badge
      expect(container.querySelectorAll('[role="combobox"]')).toHaveLength(1);
    });
  });

  describe('BookDetailModal', () => {
    it.each([
      { page: 'Catalog', variant: 'student', action: 'Reserve for Pickup' },
      { page: 'Inventory', variant: 'super_admin', action: 'Copies & acquisition' },
    ] as const)('omits the Audit Logs shortcut from $page for administrators', async ({ variant, action }) => {
      const book = makeBook();
      mockGetBookPublicDetails.mockResolvedValue({ book, availability: { hasReservation: false } });
      mockGetBookAdminDetails.mockResolvedValue({ book, copies: [makeCopy()], queue: [] });

      await renderClient(
        <PreferencesProvider initialPreferences={{ theme: 'light' }} initialRole="super_admin">
          <BookDetailModal bookId={book.id} open variant={variant} onOpenChange={vi.fn()} />
        </PreferencesProvider>
      );
      await flushPromises();

      const dialog = document.body.querySelector('[role="dialog"]')!;
      expect(dialog).toHaveTextContent(action);
      expect(dialog.querySelector('button[aria-label="Close"]')).toBeVisible();
      expect(dialog.querySelector('a[href^="/audit"]')).toBeNull();
      expect(dialog.querySelector('[aria-label="Open full page"]')).toBeNull();
      expect(dialog.querySelector('a[href="/student-catalog/' + book.id + '"], a[href="/inventory/' + book.id + '"]')).toBeNull();
    });

    it('fetches student details, displays tags overflow & metadata, and cancels reservation via dialog', async () => {
      const bookDetail: BookDetail = {
        id: 'book-1',
        title: 'Clean Architecture',
        author: 'Robert C. Martin',
        isbn: '9780134494166',
        cover_url: null,
        section: 'CS',
        location: 'Floor 2',
        available_copies: 0,
        total_copies: 2,
        categories: { name: 'Software' },
        tags: ['Arch', 'Design', 'SOLID', 'Patterns'],
        dewey_decimal: '005.1',
      };
      const availability: AvailabilityStatus = {
        nextAvailableDate: null,
        hasReservation: true,
        isReady: true,
        queuePosition: 1,
        holdExpiresAt: '2026-12-25T00:00:00Z',
        reservationId: 'res-99',
      };

      mockGetBookPublicDetails.mockResolvedValue({ book: bookDetail, availability });
      mockCancelReservation.mockResolvedValue({ success: true });

      const onOpenChange = vi.fn();
      const onCancelSuccess = vi.fn();

      const handle = await renderClient(
        <BookDetailModal
          bookId="book-1"
          open={true}
          onOpenChange={onOpenChange}
          variant="student"
          onCancelSuccess={onCancelSuccess}
        />
      );
      await flushPromises();

      expect(mockGetBookPublicDetails).toHaveBeenCalledWith('book-1');
      expect(document.body).toHaveTextContent('Clean Architecture');
      expect(document.body).toHaveTextContent('+1');
      expect(document.body).toHaveTextContent('Ready for Pickup');
      expect(document.body).toHaveTextContent('Pick up by');

      const cancelBtn = findButtonByText(document.body, 'Cancel reservation')!;
      expect(cancelBtn).toHaveClass('border-input', 'text-foreground');
      expect(cancelBtn).not.toHaveClass('text-destructive');
      await clickElement(cancelBtn);
      expect(document.body).toHaveTextContent('Cancel Reservation?');
      expect(mockCancelReservation).not.toHaveBeenCalled();

      const confirmCancelBtn = findButtonByText(document.body, 'Yes, Cancel')!;
      expect(confirmCancelBtn).toHaveClass('bg-destructive', 'text-destructive-foreground');
      await clickElement(confirmCancelBtn);
      await flushPromises();

      expect(mockCancelReservation).toHaveBeenCalledWith('res-99');
      expect(mockToastSuccess).toHaveBeenCalledWith('Reservation cancelled');
      expect(onCancelSuccess).toHaveBeenCalledTimes(1);
      expect(mockRouterRefresh).toHaveBeenCalled();
      expect(onOpenChange).toHaveBeenCalledWith(false);

      handle.unmount();
      // The modal uses the tab's shared realtime connection; it never opens a channel of its own.
      expect(removeChannelMock).not.toHaveBeenCalled();
    });

    it('toasts error when student book is not found and renders admin variant cleanly', async () => {
      mockGetBookPublicDetails.mockResolvedValue({ book: null, availability: {} });
      const handle = await renderClient(
        <BookDetailModal
          bookId="missing-book"
          open={true}
          onOpenChange={vi.fn()}
          variant="student"
        />
      );
      await flushPromises();
      expect(mockToastError).toHaveBeenCalledWith('Book not found');

      const adminBook = makeBook();
      mockGetBookAdminDetails.mockResolvedValue({
        book: adminBook,
        copies: [makeCopy()],
        queue: [],
      });
      await handle.rerender(
        <BookDetailModal
          bookId="book-1"
          open={true}
          onOpenChange={vi.fn()}
          variant="super_admin"
        />
      );
      await flushPromises();
      expect(mockGetBookAdminDetails).toHaveBeenCalledWith('book-1');
      expect(document.body).toHaveTextContent('Physical copies');
    });

    it('renders read_only description, super_admin audit link, cover error fallback, cancel error, and realtime refresh', async () => {
      let broadcast: (message: { event: string; payload: unknown }) => void = () => {};
      const rtChannel = {
        on: vi.fn().mockImplementation((type: string, _f: unknown, cb: (message: { event: string; payload: unknown }) => void) => {
          if (type === 'broadcast') broadcast = cb;
          return rtChannel;
        }),
        subscribe: vi.fn().mockReturnThis(),
      };
      mockCreateClient.mockReturnValue({
        channel: vi.fn().mockReturnValue(rtChannel),
        removeChannel: removeChannelMock,
      });

      const bookDetail: BookDetail = {
        id: 'book-ro',
        title: 'Domain-Driven Design',
        author: 'Eric Evans',
        isbn: null,
        cover_url: 'https://example.com/broken.jpg',
        section: null,
        location: null,
        description: 'Strategic design patterns.',
        available_copies: 1,
        total_copies: 1,
        categories: null,
        tags: [],
        dewey_decimal: null,
      };
      mockGetBookPublicDetails.mockResolvedValue({
        book: bookDetail,
        availability: {
          nextAvailableDate: null,
          hasReservation: true,
          isReady: false,
          queuePosition: 2,
          holdExpiresAt: null,
          reservationId: 'res-fail',
        },
      });

      const onOpenChange = vi.fn();
      const handle = await renderClient(withLive(
        <PreferencesProvider
          initialPreferences={{ theme: 'light' }}
          initialRole="super_admin"
        >
          <BookDetailModal
            bookId="book-ro"
            open={true}
            onOpenChange={onOpenChange}
            variant="read_only"
          />
        </PreferencesProvider>
      ));
      await flushPromises();

      expect(document.body).toHaveTextContent('Strategic design patterns.');
      const auditLink = document.body.querySelector('a[href="/audit?bookId=book-ro"]') as HTMLAnchorElement;
      expect(auditLink).toBeInTheDocument();
      auditLink.addEventListener('click', (e) => e.preventDefault(), { once: true });
      await clickElement(auditLink);
      expect(onOpenChange).toHaveBeenCalledWith(false);

      const coverImg = document.body.querySelector('img[alt="Domain-Driven Design"]') as HTMLImageElement;
      await act(async () => {
        coverImg.dispatchEvent(new Event('error'));
      });
      expect(document.body.querySelector('img[alt="Domain-Driven Design"]')).toHaveAttribute('src', '/images/default-book-cover.webp');

      // A change to another title is ignored; a copy of this title triggers a debounced fetchData
      const initialCalls = mockGetBookPublicDetails.mock.calls.length;
      await act(async () => {
        broadcast({ event: 'book_copies', payload: { op: 'UPDATE', rows: [{ id: 'c-x', book_id: 'other-book' }] } });
      });
      await flushPromises(550);
      expect(mockGetBookPublicDetails.mock.calls.length).toBe(initialCalls);
      await act(async () => {
        broadcast({ event: 'book_copies', payload: { op: 'UPDATE', rows: [{ id: 'c-1', book_id: 'book-ro' }] } });
      });
      await flushPromises(550);
      expect(mockGetBookPublicDetails.mock.calls.length).toBeGreaterThan(initialCalls);

      // Student variant cancel failure + fetch rejection
      mockCancelReservation.mockRejectedValueOnce(new Error('Cancel failed'));
      await handle.rerender(
        <BookDetailModal
          bookId="book-ro"
          open={true}
          onOpenChange={onOpenChange}
          variant="student"
        />
      );
      await flushPromises();
      await clickElement(findButtonByText(document.body, 'Cancel reservation')!);
      await clickElement(findButtonByText(document.body, 'Yes, Cancel')!);
      await flushPromises();
      expect(mockToastError).toHaveBeenCalledWith('Cancel failed');

      mockGetBookPublicDetails.mockRejectedValueOnce(new Error('Server unavailable'));
      await handle.rerender(
        <BookDetailModal
          bookId="book-err"
          open={true}
          onOpenChange={onOpenChange}
          variant="student"
        />
      );
      await flushPromises();
      expect(document.body.querySelector('[role="alert"]')).toHaveTextContent('Server unavailable');
    });
  });

  describe('ModernBookCard, StudentBookCard & InventoryGrid', () => {
    it('ModernBookCard displays stock/archived/out-of-stock states, image fallback, and opens modal on click/Enter', async () => {
      const book = makeBook({ available_copies: 0, total_copies: 3 });
      mockGetBookAdminDetails.mockResolvedValue({ book, copies: [], queue: [] });

      const handle = await renderClient(
          <ModernBookCard book={book} />
      );

      expect(handle.container).toHaveTextContent('Clean Architecture');
      expect(handle.container).toHaveTextContent('by Robert C. Martin');
      // No copy on the shelf: the badge says so, once.
      expect(handle.container).not.toHaveTextContent('Borrowed');
      expect(handle.container).not.toHaveTextContent(/OUT/);
      expect(handle.container).not.toHaveTextContent('available');
      expect(handle.container.textContent?.match(/Out of Stock/g)).toHaveLength(1);
      const metadata = handle.container.querySelector('dl')!;
      expect(Array.from(metadata.querySelectorAll('dt'), (label) => label.textContent?.trim())).toEqual(['Location:', 'ISBN:', 'Call no.:']);
      expect(metadata.querySelector('dd')).toHaveTextContent('Shelf A-2');

      // Image error fallback
      const img = handle.container.querySelector('img') as HTMLImageElement;
      await act(async () => {
        img.dispatchEvent(new Event('error'));
      });
      expect(handle.container.querySelector('img')).toHaveAttribute('src', '/images/default-book-cover.webp');

      // Keyboard Enter opens modal
      const cardTrigger = handle.container.querySelector('[role="button"]')!;
      await pressKey(cardTrigger, 'Enter');
      await flushPromises();
      expect(document.body.querySelector('[role="dialog"]')).toBeInTheDocument();

      // A copy on the shelf shows the count and no Out of Stock label
      await handle.rerender(
          <ModernBookCard book={makeBook({ available_copies: 2, total_copies: 3 })} />
      );
      expect(handle.container).toHaveTextContent('2 / 3 available');
      expect(handle.container).not.toHaveTextContent('Out of Stock');

      // Archived book renders Archived badge
      await handle.rerender(
          <ModernBookCard book={makeBook({ is_active: false })} />
      );
      expect(handle.container).toHaveTextContent('Archived');
    });

    it('StudentBookCard renders reservation badge and opens student BookDetailModal on title click', async () => {
      const book = makeBook({ available_copies: 1, total_copies: 2 });
      mockGetBookPublicDetails.mockResolvedValue({
        book,
        availability: {
          nextAvailableDate: null,
          hasReservation: true,
          isReady: true,
          queuePosition: 1,
          holdExpiresAt: '2026-12-20T00:00:00Z',
          reservationId: 'r-1',
        },
      });

      const { container } = await renderClient(
          <StudentBookCard
            book={book}
            reservedInfo={{ status: 'READY', queuePosition: 1, holdExpiresAt: '2026-12-20T00:00:00Z' }}
          />
      );

      expect(container).toHaveTextContent('Ready');
      expect(container).toHaveTextContent('1 / 2 left1 of 2 copies available');

      const titleBtn = container.querySelector('button[aria-label="View details for Clean Architecture"]');
      await clickElement(titleBtn);
      await flushPromises();
      expect(document.body.querySelector('[role="dialog"]')).toBeInTheDocument();
      expect(mockGetBookPublicDetails).toHaveBeenCalledWith('book-1');
    });

    it('keeps catalog availability and reservation states in the same card footer', async () => {
      const { container, rerender } = await renderClient(
          <StudentBookCard book={makeBook({ title: 'Dusk', section: 'General', available_copies: 0, total_copies: 1 })}
            reservedInfo={{ status: 'READY', queuePosition: 1, holdExpiresAt: '2026-12-03T17:00:00Z' }} />
      );
      const card = container.querySelector('article');
      const footer = card?.querySelector('footer');
      expect(card).toHaveClass('border', 'border-input/60', 'hover:border-primary/40');
      expect(footer).toHaveClass('border-t', 'border-border');
      expect(footer).not.toHaveTextContent('copies available');
      expect(footer?.firstElementChild).toHaveTextContent('Out of Stock');
      expect(footer?.firstElementChild).toHaveClass('bg-destructive');
      expect(footer?.querySelector('button')).toBeNull();
      const ready = footer?.querySelector('[role="status"]');
      expect(ready).toHaveTextContent('Ready (until Dec 4)');
      expect(ready).toHaveClass('status-success');
      expect(ready).not.toHaveClass('animate-pulse');
      expect(container.querySelector('article > div')).not.toHaveTextContent('Ready');
      expect(footer).not.toHaveTextContent('General');

      await rerender(
        <StudentBookCard book={makeBook({ available_copies: 0, total_copies: 0 })} />
      );
      expect(container.querySelector('article')).toHaveClass('border-input/60');
      expect(container.querySelector('article > footer')).toHaveTextContent('Unavailable');
      expect(container.querySelector('article > footer button')).toBeNull();
    });

    it('InventoryGrid shows the empty state (canManage true/false) and one card per book', async () => {
      const handle = await renderClient(
          <InventoryGrid books={[]} canManage={true} />
      );
      expect(handle.container).toHaveTextContent('No books in inventory yet');
      expect(handle.container.querySelector('a[href="/inventory/add"]')).toHaveTextContent('Add Book');

      await handle.rerender(
          <InventoryGrid books={[]} canManage={false} />
      );
      expect(handle.container.querySelector('a[href="/inventory/add"]')).not.toBeInTheDocument();

      const books = [
        makeBook({ id: 'b-1', title: 'Book One', available_copies: 2, total_copies: 2 }),
        makeBook({ id: 'b-2', title: 'Book Two', available_copies: 0, total_copies: 1 }),
      ];

      await handle.rerender(
          <InventoryGrid books={books} />
      );
      expect(handle.container).toHaveTextContent('Book One');
      expect(handle.container).toHaveTextContent('Book Two');
    });
  });

  describe('ModernInventoryClient', () => {
    const categories: Category[] = [
      { id: 'cat-1', name: 'Computer Science' },
      { id: 'cat-2', name: 'History' },
    ];

    function makeStaffProfile(role: 'librarian' | 'patron'): ProfileData {
      return {
        id: 'staff-1',
        full_name: 'Librarian User',
        email: 'lib@alabang.sti.edu.ph',
        role,
        status: 'ACTIVE',
        student_id: null,
        department: 'Library',
        avatar_url: null,
        address: null,
        phone: null,
        updated_at: '2026-01-01T00:00:00Z',
        permissions: { manage_circulation: true, manage_attendance: true, view_admin_dashboard: true },
      };
    }

    it('filters by section from the Filters panel', async () => {
      mockSearchParamsString = 'section=Reference&shelf=12-C';
      const { container } = await renderInventory({ sections: ['Filipiniana', 'Reference'] });
      await clickElement(container.querySelector('button[aria-label*="Filters"]'));
      const trigger = document.body.querySelector('[aria-label="Section"]');
      expect(trigger).toHaveTextContent('Reference');
      expect(document.body.querySelector('#inventory-shelf')).toHaveValue('12-C');
      await selectRadixOption(trigger, 'Filipiniana');
      expect(mockRouterReplace).toHaveBeenLastCalledWith(expect.stringMatching(/section=Filipiniana.*shelf=12-C|shelf=12-C.*section=Filipiniana/), { scroll: false });
    });

    // Every row is a new title, as for an empty catalog.
    const outcomesFor = (books: { rowNumber: number; title: string; author: string; isbn: string; stock: number }[]) =>
      books.map(({ rowNumber, title, author, isbn, stock }) => ({ row: rowNumber, title, author, isbn, outcome: 'new', copies: stock, reason: 'New title' }));

    function renderInventory(props: Partial<React.ComponentProps<typeof ModernInventoryClient>> = {}) {
      const canManage = props.canManage ?? true;
      const role = canManage ? 'librarian' : 'patron';
      return renderClient(withLive(
          <PreferencesProvider
            initialPreferences={{ theme: 'light' }}
            initialRole={role}
            initialProfile={makeStaffProfile(role)}
          >
            <BatchTaskProvider>
              <ModernInventoryClient
                books={[makeBook()]}
                totalItems={24}
                categories={categories}
                canManage={true}
                {...props}
              />
            </BatchTaskProvider>
          </PreferencesProvider>
      ));
    }

    it('handles search submit, clear search, filter sheet toggles, reset all, and pagination', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response(JSON.stringify({ jobs: [] }), { status: 200 }))
      );
      const { container } = await renderInventory();

      const searchInput = container.querySelector('input[aria-label="Search inventory"]') as HTMLInputElement;
      await typeIntoInput(searchInput, 'refactoring');
      await submitForm(searchInput.closest('form'));
      expect(mockRouterReplace).toHaveBeenCalledWith('?q=refactoring', { scroll: false });

      await clickElement(container.querySelector('button[aria-label="Clear search"]'));
      expect(searchInput.value).toBe('');

      // Open Filters Sheet
      await clickElement(container.querySelector('button[aria-label="Filters"]'));
      expect(document.body).toHaveTextContent('Catalog status');

      await clickElement(findButtonByText(document.body, 'Archived'));
      expect(mockRouterReplace).toHaveBeenCalledWith(expect.stringContaining('status=ARCHIVED'), { scroll: false });

      await clickElement(findButtonByText(document.body, 'History'));
      expect(mockRouterReplace).toHaveBeenCalledWith(expect.stringContaining('categoryId=cat-2'), { scroll: false });

      const shelf = document.body.querySelector<HTMLInputElement>('#inventory-shelf')!;
      await typeIntoInput(shelf, ' 12-C ');
      await submitForm(shelf.closest('form'));
      expect(mockRouterReplace).toHaveBeenCalledWith(expect.stringContaining('shelf=12-C'), { scroll: false });

      await clickElement(findButtonByText(document.body, 'Reset All'));
      expect(mockRouterReplace).toHaveBeenLastCalledWith('?', { scroll: false });

      await clickElement(findButtonByText(document.body, 'Done'));
      await flushPromises();

      // Pagination
      await clickElement(container.querySelector('button[aria-label="Next page"]'));
      expect(mockRouterReplace).toHaveBeenCalledWith('?page=2', { scroll: false });
    });

    it('executes Batch Operations tabs: JSON Import, ISBN Fallback, and Export (Excel/CSV/JSON/ZIP)', async () => {
      const createObjectURLSpy = vi.fn((_blob: Blob) => 'blob:mock-export');
      vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: createObjectURLSpy, revokeObjectURL: vi.fn() }));
      const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

      let queuedJobs: Array<{
        id: string;
        label: string;
        created_at: string;
        items: Array<{
          id: string;
          isbn: string | null;
          book_id: string | null;
          status: 'queued' | 'processing' | 'retry' | 'complete' | 'review' | 'failed';
          metadata_status: 'pending' | 'complete' | 'missing';
          cover_status: 'pending' | 'complete' | 'missing';
          title: string | null;
          attempts: number;
          error: string | null;
          next_attempt_at: string | null;
        }>;
      }> = [];

      const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/catalog/import-jobs' && init?.method === 'POST') {
          queuedJobs = [
            {
              id: 'job-1',
              label: 'ISBN import',
              created_at: '2026-11-14T00:00:00Z',
              items: [
                {
                  id: 'item-1',
                  isbn: '9780135957059',
                  book_id: 'book-pragmatic',
                  status: 'complete',
                  metadata_status: 'complete',
                  cover_status: 'complete',
                  title: 'The Pragmatic Programmer',
                  attempts: 1,
                  error: null,
                  next_attempt_at: null,
                },
              ],
            },
          ];
          return new Response(JSON.stringify({ jobId: 'job-1' }), { status: 200 });
        }
        if (url === '/api/catalog/import-jobs/process') {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url === '/api/catalog/import-jobs') {
          return new Response(JSON.stringify({ jobs: queuedJobs }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      });
      vi.stubGlobal('fetch', fetchSpy);

      mockBatchImportBooks.mockResolvedValue({
        success: true,
        imported: 1,
        copiesAdded: 2,
        duplicates: 0,
        rows: [{ row: 1, title: 'Clean Code', author: 'Robert C. Martin', isbn: '', outcome: 'new', copies: 2, reason: 'New title' }],
        accessions: { first: 'ACC-00010', last: 'ACC-00011' },
        logs: ['Imported Clean Code'],
      });
      mockPreviewBatchImport.mockImplementation(async (books) => outcomesFor(books));
      mockGetBooksForExport.mockResolvedValue([
        {
          id: 'b-1',
          title: '=SUM(1,1) QA-CSV-Probe',
          author: 'Robert Martin',
          isbn: '9780132350884',
          dewey_decimal: '005.1',
          description: 'Craftsmanship',
          published_year: 2008,
          cover_url: null,
          tags: ['Code'],
          location: 'Shelf A',
          section: 'CS',
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          total_copies: 4,
          available_copies: 3,
          categories: { name: 'CS' },
        },
      ]);

      const { container } = await renderInventory();
      await flushPromises();
      await clickElement(container.querySelector('button[aria-label="Batch operations"]'));
      await importFormReady();
      expect(document.body.querySelector('[role="dialog"] h2')).toHaveTextContent('Batch Operations');

      // Tab 1: Import JSON file
      const fileInput = document.body.querySelector('input[aria-label="Choose JSON, CSV or Excel file"]') as HTMLInputElement;
      const jsonContent = JSON.stringify([
        { title: 'Clean Code', author: 'Robert C. Martin', isbn: '9780132350884', copies: 2 },
      ]);
      const jsonFile = new File([jsonContent], 'books.json', { type: 'application/json' });
      await act(async () => {
        Object.defineProperty(fileInput, 'files', { value: [jsonFile], configurable: true });
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await flushPromises(50);

      expect(document.body).toHaveTextContent('Check before importing');
      expect(mockBatchImportBooks).not.toHaveBeenCalled();

      await clickElement(findButtonByText(document.body, 'Import 1 new title and 2 copies'));
      await flushPromises();
      expect(mockBatchImportBooks).toHaveBeenCalledWith(
        [expect.objectContaining({ title: 'Clean Code', author: 'Robert C. Martin', stock: 2 })],
        { addCopiesToDuplicates: false }
      );
      expect(document.body).toHaveTextContent('Import finished');
      expect(document.body).toHaveTextContent('New accession numbers: ACC-00010 to ACC-00011');

      // The new copies' numbers are carried to the label panel
      await clickElement(findButtonByText(document.body, 'Print QR labels for these copies'));
      expect(document.body.querySelector('#qr-accession-selection')).toHaveValue('ACC-00010–ACC-00011');
      expect(Array.from(document.body.querySelectorAll('[role="tab"]')).map((item) => item.getAttribute('aria-selected'))).toEqual(['false', 'true']);
      expect(document.body.querySelector('input[type="radio"][value="labels"]')).toBeChecked();

      // ISBN list (queues job via BatchTaskProvider)
      await batchTab('Import');
      await clickElement(findButtonByText(document.body, 'Type a list of ISBNs instead'));
      const isbnTextarea = document.body.querySelector('#inventory-isbns') as HTMLTextAreaElement;
      await typeIntoInput(isbnTextarea, '978-0135957059');
      await clickElement(findButtonByText(document.body, 'Import 1 title'));
      await flushPromises();
      expect(isbnTextarea.value).toBe('');
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/catalog/import-jobs',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"9780135957059"'),
        })
      );
      expect(fetchSpy).toHaveBeenCalledWith('/api/catalog/import-jobs/process', expect.objectContaining({ method: 'POST' }));
      expect(document.body).toHaveTextContent('Import item status');
      expect(document.body).toHaveTextContent('9780135957059 — The Pragmatic Programmer: saved.');

      // Export
      await batchTab('Export');
      // Export keeps QR labels, the choice last used in it
      expect(document.body.querySelector('input[type="radio"][value="labels"]')).toBeChecked();
      await selectExportContents('books');
      await clickElement(findButtonByText(document.body, 'Clear'));
      expect(findButtonByText(document.body, 'Download book list')).toBeDisabled();
      await clickElement(findButtonByText(document.body, 'Select all'));
      expect(findButtonByText(document.body, 'Download book list')).not.toBeDisabled();

      await clickElement(findButtonByText(document.body, 'Download book list'));
      await vi.waitFor(() => {
        expect(mockXlsxWriteFile).toHaveBeenCalledWith(expect.anything(), 'lumina_catalog_export.xlsx');
      });

      await selectBookListFormat('csv');
      await clickElement(findButtonByText(document.body, 'Download book list'));
      await vi.waitFor(() => {
        expect(createObjectURLSpy).toHaveBeenCalled();
        expect(anchorClickSpy).toHaveBeenCalled();
      });

      const csvBlob = createObjectURLSpy.mock.calls.at(-1)?.[0] as unknown as Blob;
      const csvText = await new Promise<string>((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsText(csvBlob); });
      expect(csvText).toContain("'=SUM(1,1) QA-CSV-Probe");
      // Copy counts are part of the report (P5-INV-022)
      expect(csvText).toContain('Status,Total Copies,Available Copies');
      expect(csvText).toContain('Active,4,3');

      await selectBookListFormat('json');
      await clickElement(findButtonByText(document.body, 'Download book list'));
      await flushPromises();
      expect(mockToastSuccess).toHaveBeenCalledWith('Catalog exported to JSON successfully!');
    });

    it('shows acquisition row errors before import and downloads Copy Records independently of catalog columns', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ jobs: [] }))));
      const createObjectURL = vi.fn(() => 'blob:copy-records');
      vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL: vi.fn() }));
      const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      mockGetCopyRecordsForExport.mockResolvedValue('Accession number,Status\nACC-00001,AVAILABLE');
      mockBatchImportBooks.mockResolvedValue({ success: true, imported: 1, copiesAdded: 1, duplicates: 0, rows: [], logs: [] });
      mockPreviewBatchImport.mockImplementation(async (books) => outcomesFor(books));
      const { container } = await renderInventory();
      await clickElement(container.querySelector('button[aria-label="Batch operations"]'));
      await importFormReady();

      const input = document.body.querySelector('input[type="file"]');
      const csv = new File([
        'Title,Author,ISBN,Acquisition method,Acquisition date,Price per copy\n',
        'Purchased,Author,0123456789,Purchased,2024-02-29,15.25\n\n',
        'Typo,Author,,Donated,2024-02-30,\n',
      ], 'acquisition.csv', { type: 'text/csv' });
      await act(async () => {
        Object.defineProperty(input, 'files', { value: [csv] });
        input?.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await flushPromises(50);
      expect(document.body).toHaveTextContent('Row 4');
      expect(document.body).toHaveTextContent('Cannot import (1)');
      await clickElement(findButtonByText(document.body, 'Import 1 new title and 1 copy'));
      expect(mockBatchImportBooks).toHaveBeenCalledWith([
        expect.objectContaining({
          title: 'Purchased', isbn: '0123456789', rowNumber: 2,
          acquisition: { method: 'PURCHASED', acquiredOn: '2024-02-29', purchasePrice: '15.25' },
        }),
      ], { addCopiesToDuplicates: false });

      await batchTab('Export');
      await selectExportContents('books');
      await clickElement(findButtonByText(document.body, 'Clear'));
      await selectExportContents('copies');
      await clickElement(findButtonByText(document.body, 'Download copy records'));
      expect(mockGetCopyRecordsForExport).toHaveBeenCalledOnce();
      expect(mockGetBooksForExport).not.toHaveBeenCalled();
      expect((download.mock.contexts[0] as HTMLAnchorElement).download).toBe('lumina_copy_records.csv');
      download.mockRestore();
    });

    it('hides admin actions when canManage is false', async () => {
      const { container } = await renderInventory({ canManage: false });
      expect(container.querySelector('button[aria-label="Batch operations"]')).not.toBeInTheDocument();
      expect(container.querySelector('a[href="/inventory/add"]')).not.toBeInTheDocument();
    });

    it('covers CSV import, duplicate copies toggle, validation errors, sorting, category toggles, and export error/ZIP branches', async () => {
      let broadcast: (message: { event: string; payload: unknown }) => void = () => {};
      const rtChannel = {
        on: vi.fn().mockImplementation((type: string, _f: unknown, cb: (message: { event: string; payload: unknown }) => void) => {
          if (type === 'broadcast') broadcast = cb;
          return rtChannel;
        }),
        subscribe: vi.fn().mockReturnThis(),
      };
      mockCreateClient.mockReturnValue({
        channel: vi.fn().mockReturnValue(rtChannel),
        removeChannel: removeChannelMock,
      });
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response(JSON.stringify({ jobs: [] }), { status: 200 }))
      );
      mockSearchParamsString = 'q=clean&categoryId=cat-1';

      const { container } = await renderInventory({ books: [], totalItems: 0 });
      await flushPromises();

      // A live inventory change triggers one merged router.refresh()
      await act(async () => {
        broadcast({ event: 'books', payload: { op: 'UPDATE', rows: [{ id: 'book-1' }] } });
        broadcast({ event: 'book_copies', payload: { op: 'UPDATE', rows: [{ id: 'c-1', book_id: 'book-1' }] } });
      });
      await flushPromises(800);
      expect(mockRouterRefresh).toHaveBeenCalledTimes(1);

      // Debounced search + "Searching..." indicator when typed query differs from urlQuery
      const searchInput = container.querySelector('input[aria-label="Search inventory"]') as HTMLInputElement;
      await typeIntoInput(searchInput, 'design');
      expect(container).toHaveTextContent('Searching...');
      await flushPromises(350);
      expect(mockRouterReplace).toHaveBeenCalledWith('?q=design&categoryId=cat-1', { scroll: false });

      // Filter sheet: Sort select (includes Best Match when q is present) + category toggle + All Categories
      await clickElement(container.querySelector('button[aria-label^="Filters"]'));
      await selectRadixOption(document.body.querySelector('button[aria-label="Sort by"]'), 'Title A-Z');
      expect(mockRouterReplace).toHaveBeenCalledWith(expect.stringContaining('sort=title_asc'), { scroll: false });

      await clickElement(findButtonByText(document.body, 'Computer Science'));
      expect(mockRouterReplace).toHaveBeenCalledWith(expect.not.stringContaining('categoryId='), { scroll: false });
      await clickElement(findButtonByText(document.body, 'All Categories'));
      expect(mockRouterReplace).toHaveBeenCalled();
      await clickElement(findButtonByText(document.body, 'Done'));
      await flushPromises();

      // Open Batch Operations modal
      await clickElement(container.querySelector('button[aria-label="Batch operations"]'));
      await importFormReady();
      const uploadFile = async (file: File) => {
        const input = document.body.querySelector('input[aria-label="Choose JSON, CSV or Excel file"]') as HTMLInputElement;
        await act(async () => {
          Object.defineProperty(input, 'files', { value: [file], configurable: true });
          input.dispatchEvent(new Event('change', { bubbles: true }));
        });
        await flushPromises(50);
      };

      // Unsupported extension
      await uploadFile(new File(['hello'], 'notes.txt', { type: 'text/plain' }));
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent('notes.txt: Unsupported file format. Choose an Excel, CSV or JSON file.');

      // Empty JSON array
      await uploadFile(new File(['[]'], 'empty.json', { type: 'application/json' }));
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent('empty.json: The file appears to be empty.');

      // Missing title/author rows
      await uploadFile(new File([JSON.stringify([{ isbn: '123' }])], 'no-title.json', { type: 'application/json' }));
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent('no-title.json: No rows with both a title and an author were found.');

      // Invalid JSON syntax
      await uploadFile(new File(['{bad-json'], 'broken.json', { type: 'application/json' }));
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent('broken.json: The JSON in this file is not valid.');

      // A file with an accession column opens the register import instead of the title list
      await uploadFile(new File(['Accession No.,Book Title,Author\n4622,Noli Me Tangere,Jose Rizal\n6367a,Noli Me Tangere,Jose Rizal\n'], 'register.csv', { type: 'text/csv' }));
      await flushPromises(50);
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toBeNull();
      expect(document.body).toHaveTextContent('Accession register found');
      expect(document.body).toHaveTextContent('2 register rows');
      expect(document.body).not.toHaveTextContent('Check before importing');
      expect(findButtonByText(document.body, 'Import 2 copies')).toBeEnabled();
      await clickElement(findButtonByText(document.body, 'Remove file'));
      expect(document.body).not.toHaveTextContent('Accession register found');
      await uploadFile(new File(['Accession No.,Book Title\n'], 'empty.csv', { type: 'text/csv' }));
      expect(document.body.querySelector('[role="dialog"] [role="alert"]')).toHaveTextContent('empty.csv: The register has no rows below its headings.');

      // Valid CSV import with Remove File and addCopiesToDuplicates toggle
      mockPreviewBatchImport.mockImplementation(async (books) => outcomesFor(books));
      const csvText = 'Title,Author,ISBN,Copies\nRefactoring,Martin Fowler,9780201485677,3\n';
      const csvFile = new File([csvText], 'books.csv', { type: 'text/csv' });
      // Ensure File.arrayBuffer / FileReader reads CSV buffer cleanly
      await uploadFile(csvFile);
      expect(document.body).toHaveTextContent('Check before importing');

      await clickElement(findButtonByText(document.body, 'Remove file'));
      expect(document.body).not.toHaveTextContent('Check before importing');

      await uploadFile(csvFile);
      const dupCheckbox = document.body.querySelector('input[type="checkbox"]') as HTMLInputElement;
      await clickElement(dupCheckbox);
      expect(dupCheckbox.checked).toBe(true);
      expect(mockPreviewBatchImport).toHaveBeenLastCalledWith([expect.objectContaining({ title: 'Refactoring' })], { addCopiesToDuplicates: true });

      mockBatchImportBooks.mockResolvedValueOnce({ success: false, error: 'Nothing was saved.' });
      await clickElement(findButtonByText(document.body, 'Import 1 new title and 3 copies'));
      await flushPromises();
      expect(mockToastError).toHaveBeenCalledWith('Import failed: Nothing was saved.');

      mockBatchImportBooks.mockRejectedValueOnce(new Error('Import crash'));
      await clickElement(findButtonByText(document.body, 'Import 1 new title and 3 copies'));
      await flushPromises();
      expect(mockToastError).toHaveBeenCalledWith('Import failed: Import crash');

      // ISBN list: nothing to send, and more than 500
      await clickElement(findButtonByText(document.body, 'Type a list of ISBNs instead'));
      const isbnTextarea = document.body.querySelector('#inventory-isbns') as HTMLTextAreaElement;
      await typeIntoInput(isbnTextarea, ' , \n ');
      expect(findButtonByText(document.body, 'Import titles')).toBeDisabled();

      const valid = ['9780743273565', '9780451524935', '9780061120084', '9780132350884', '9780201485677', '9780135957059', '9780134494166', '9780306406157', '9780140449136', '9780141439518', '9780679783268'];
      await typeIntoInput(isbnTextarea, valid.flatMap((isbn) => Array(46).fill(isbn)).slice(0, 501).join('\n'));
      expect(document.body).toHaveTextContent('At most 500 entries can be sent at once.');
      expect(findButtonByText(document.body, 'Import 11 titles')).toBeDisabled();

      // Export error paths + ZIP covers export
      await batchTab('Export');
      await selectExportContents('books');
      mockGetBooksForExport.mockRejectedValue(new Error('Export DB down'));
      await clickElement(findButtonByText(document.body, 'Download book list'));
      await flushPromises();
      expect(mockToastError).toHaveBeenCalledWith('Excel export failed: Export DB down');

      await selectBookListFormat('csv');
      await clickElement(findButtonByText(document.body, 'Download book list'));
      await flushPromises();
      expect(mockToastError).toHaveBeenCalledWith('CSV export failed: Export DB down');

      await selectBookListFormat('json');
      await clickElement(findButtonByText(document.body, 'Download book list'));
      await flushPromises();
      expect(mockToastError).toHaveBeenCalledWith('JSON export failed: Export DB down');

      // Nothing to download: the reason is shown here instead of a raw error page
      vi.mocked(fetch).mockImplementation(async () => Response.json({ error: 'No book covers found to export' }, { status: 404 }));
      await selectExportContents('covers');
      await clickElement(findButtonByText(document.body, 'Download cover images'));
      await flushPromises();
      expect(fetch).toHaveBeenLastCalledWith('/api/catalog/export/covers');
      expect(mockToastError).toHaveBeenCalledWith('Covers export failed: No book covers found to export');
    });

    it('supports Cards/Table view toggle (view=table), Download Template, and View Report preview with Export and Print (WP5 #1, #2)', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(new Response(JSON.stringify({ jobs: [] }), { status: 200 }))
      );
      const printSpy = vi.fn();
      vi.stubGlobal('print', printSpy);

      // 1. Toggle from Cards to Table updates URL with view=table and persists inventoryView
      const fetchMock = vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify({ ok: true, preferences: { theme: 'light', inventoryView: 'table' }, jobs: [] }), { status: 200 })
        )
      );
      vi.stubGlobal('fetch', fetchMock);
      const { container } = await renderInventory();
      await flushPromises();
      const tableBtn = findButtonByText(container, 'Table');
      expect(tableBtn).toHaveAttribute('aria-pressed', 'false');
      const previousUrl = window.location.href;
      window.history.replaceState(null, '', '/inventory?categoryId=cs&page=2');
      try {
        await clickElement(tableBtn);
        expect(window.location.search).toBe('?categoryId=cs&page=2&view=table');
        expect(mockRouterReplace).not.toHaveBeenCalled();
      } finally {
        window.history.replaceState(null, '', previousUrl);
      }
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/ui-preferences',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ inventoryView: 'table' }),
        })
      );

      // 1b. Saved inventoryView="table" preference is restored when returning to /inventory without ?view=
      cleanupClients();
      mockSearchParamsString = '';
      const restoredRender = await renderClient(
          <PreferencesProvider
            initialPreferences={{ theme: 'light', inventoryView: 'table' }}
            initialRole="librarian"
            initialProfile={makeStaffProfile('librarian')}
          >
            <BatchTaskProvider>
              <ModernInventoryClient
                books={[makeBook({ title: 'Restored Table Book' })]}
                totalItems={1}
                categories={categories}
                canManage={true}
              />
            </BatchTaskProvider>
          </PreferencesProvider>
      );
      await flushPromises();
      expect(findButtonByText(restoredRender.container, 'Table')).toHaveAttribute('aria-pressed', 'true');
      expect(restoredRender.container.querySelector('table')).toHaveTextContent('Restored Table Book');

      // 2. Rendering with view=table displays table rows with title, author, ISBN, category, copies, status
      cleanupClients();
      mockSearchParamsString = 'view=table&q=Clean&status=ALL&categoryId=cat-1';
      const books = [
        makeBook({
          id: 'b-avail',
          title: 'Clean Code',
          author: 'Robert C. Martin',
          isbn: '9780132350884',
          categories: { name: 'Computer Science' },
          available_copies: 2,
          total_copies: 5,
          is_active: true,
        }),
        makeBook({
          id: 'b-out',
          title: 'Clean Architecture',
          author: 'Robert C. Martin',
          isbn: '9780134494166',
          categories: { name: 'Computer Science' },
          available_copies: 0,
          total_copies: 3,
          is_active: true,
        }),
        makeBook({
          id: 'b-arch',
          title: 'Legacy Systems',
          author: 'Old Author',
          isbn: '9780000000000',
          categories: { name: 'History' },
          available_copies: 1,
          total_copies: 1,
          is_active: false,
        }),
      ];

      const tableRender = await renderInventory({ books, totalItems: 3 });
      await flushPromises();
      expect(findButtonByText(tableRender.container, 'Table')).toHaveAttribute('aria-pressed', 'true');
      const table = tableRender.container.querySelector('table');
      expect(table).not.toBeNull();
      expect(table).toHaveTextContent('Clean Code');
      expect(table).toHaveTextContent('Robert C. Martin');
      expect(table).toHaveTextContent('9780132350884');
      expect(table).toHaveTextContent('Computer Science');
      expect(table).toHaveTextContent('2 / 5');
      expect(table).toHaveTextContent('Available');
      expect(table).toHaveTextContent('0 / 3');
      expect(table).toHaveTextContent('Out of Stock');
      expect(table).toHaveTextContent('Archived');

      // Row click opens BookDetailModal
      mockGetBookAdminDetails.mockResolvedValueOnce({
        book: books[0],
        copies: [],
        queue: [],
      });
      const firstRow = tableRender.container.querySelector('tbody tr') as HTMLElement;
      await clickElement(firstRow);
      await flushPromises();
      expect(mockGetBookAdminDetails).toHaveBeenCalledWith('b-avail');

      // 3. Batch Operations -> Download Template produces lumina_import_template.xlsx
      await clickElement(tableRender.container.querySelector('button[aria-label="Batch operations"]'));
      await importFormReady();
      await clickElement(findButtonByText(document.body, 'Download title list template'));
      await vi.waitFor(() => {
        expect(mockXlsxWriteFile).toHaveBeenCalledWith(expect.anything(), 'lumina_import_template.xlsx');
      });

      // 4. Batch Operations -> Export -> View Report previews exact selected columns + filtered rows
      mockGetBooksForExport.mockResolvedValueOnce([
        {
          id: 'b-avail',
          title: 'Clean Code',
          author: 'Robert C. Martin',
          isbn: '9780132350884',
          dewey_decimal: '005.1',
          description: 'Software craftsmanship',
          published_year: 2008,
          cover_url: null,
          tags: ['Code'],
          location: 'Shelf A',
          section: 'CS',
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          categories: { name: 'Computer Science' },
        },
      ]);

      await batchTab('Export');
      await selectExportContents('books');
      // Uncheck Description so preview only shows selected columns
      const descCheckbox = Array.from(document.body.querySelectorAll('label')).find((el) =>
        el.textContent?.includes('Description')
      )?.querySelector('input[type="checkbox"]') as HTMLInputElement;
      await clickElement(descCheckbox);
      expect(descCheckbox.checked).toBe(false);

      await clickElement(findButtonByText(document.body, 'Preview report'));
      await flushPromises();

      expect(mockGetBooksForExport).toHaveBeenCalledWith(
        expect.objectContaining({
          query: 'Clean',
          categoryId: 'cat-1',
          status: 'ALL',
        })
      );
      expect(document.body).toHaveTextContent('Inventory Report Preview');
      expect(document.body).toHaveTextContent('1 record');
      expect(document.body).toHaveTextContent('Clean Code');
      expect(document.body).not.toHaveTextContent('Software craftsmanship');

      // Print & Export buttons inside report preview
      await clickElement(findButtonByText(document.body, 'Print'));
      expect(printSpy).toHaveBeenCalledTimes(1);

      mockGetBooksForExport.mockResolvedValueOnce([
        {
          id: 'b-avail',
          title: 'Clean Code',
          author: 'Robert C. Martin',
          isbn: '9780132350884',
          dewey_decimal: '005.1',
          description: 'Software craftsmanship',
          published_year: 2008,
          cover_url: null,
          tags: ['Code'],
          location: 'Shelf A',
          section: 'CS',
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          categories: { name: 'Computer Science' },
        },
      ]);
      await clickElement(findButtonByText(document.body, 'Export (.xlsx)'));
      await vi.waitFor(() => {
        expect(mockXlsxWriteFile).toHaveBeenCalledWith(expect.anything(), 'lumina_catalog_export.xlsx');
      });
    });
  });

  describe('MyCardContainer', () => {
    const baseData = {
      fullName: 'Juan Dela Cruz',
      studentId: '2024-0099',
      cardNumber: 'LIB-2024-0099',
      department: 'BS Computer Science',
      status: 'active' as const,
      avatarUrl: null,
      address: 'Alabang, Muntinlupa',
      phone: '09171234567',
    };

    it('hydrates assets status, retries on error, flips front/back, and opens QR dialog', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, status: 500 })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            qr_url: 'https://example.com/hydrated-qr.png',
            profile_url: 'https://example.com/avatar.png',
            qr_exists: true,
            profile_exists: true,
            ready: true,
          }),
        });
      vi.stubGlobal('fetch', fetchMock);

      const { container } = await renderClient(
          <MyCardContainer card={baseData} />
      );
      await flushPromises();

      // Error banner shown with Retry
      const alert = container.querySelector('[role="alert"]');
      expect(alert).toHaveTextContent("The card service couldn't load your QR. Try again.");
      await clickElement(findButtonByText(container, 'Retry'));
      await flushPromises();
      expect(container.querySelector('[role="alert"]')).toBeNull();

      // Flip front / back
      const frontContainer = container.querySelector('#library-card-front')!;
      const backContainer = container.querySelector('#library-card-back')!;
      expect(frontContainer).not.toHaveClass('invisible');
      expect(backContainer).toHaveClass('invisible');

      await clickElement(findButtonByText(container, 'Show card back'));
      expect(frontContainer).toHaveClass('invisible');
      expect(backContainer).not.toHaveClass('invisible');
      expect(findButtonByText(container, 'Show card front')).toBeDefined();

      await clickElement(findButtonByText(container, 'Show card front'));

      // Expand QR dialog
      await clickElement(container.querySelector('button[aria-label="Expand QR code"]'));
      expect(document.body.querySelector('[role="dialog"]')).toBeInTheDocument();
      expect(document.body).toHaveTextContent('Library Card QR');
      expect(document.body).toHaveTextContent('LIB-2024-0099');
    });

    it('exports the front and back as one PNG', async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          qr_url: 'https://example.com/qr.png',
          profile_url: '',
          qr_exists: true,
          profile_exists: false,
          ready: true,
        }),
      });
      vi.stubGlobal('fetch', fetchMock);

      // Stub Image loading & Canvas 2D context for export tests
      class MockImage {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        private _src = '';
        set src(val: string) {
          this._src = val;
          queueMicrotask(() => this.onload?.());
        }
        get src() {
          return this._src;
        }
      }
      vi.stubGlobal('Image', MockImage);

      const mockCtx = {
        createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
        fillStyle: '',
        fillRect: vi.fn(),
        drawImage: vi.fn(),
      };
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
        mockCtx as unknown as CanvasRenderingContext2D
      );
      vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,EXPORTED');
      const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

      const handle = await renderClient(
          <MyCardContainer card={baseData} />
      );
      await flushPromises();

      expect(handle.container).toHaveTextContent('Official Library ID');
      await clickElement(findButtonByText(handle.container, 'Export'));
      await flushPromises(50);
      expect(mockToPng).toHaveBeenCalledTimes(2);
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);

      expect(mockCtx.drawImage).toHaveBeenCalledTimes(2);
    });

    it('Export never hangs: a stalled or failed render shows an error toast and restores the Export button', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          qr_url: 'https://example.com/qr.png',
          profile_url: '',
          qr_exists: true,
          profile_exists: false,
          ready: true,
        }),
      }));
      const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

      const handle = await renderClient(
          <MyCardContainer card={baseData} />
      );
      await flushPromises();

      // 1. html-to-image never settles (blocked font / cross-origin image).
      mockToPng.mockImplementation(() => new Promise(() => {}));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        await clickElement(findButtonByText(handle.container, 'Export'));
        expect(handle.container).toHaveTextContent('Exporting...');
        await act(async () => {
          await vi.advanceTimersByTimeAsync(20_000);
        });
      } finally {
        vi.useRealTimers();
      }
      expect(mockToastError).toHaveBeenCalledWith(
        "Couldn't export your card. Check your connection and try again."
      );
      expect(handle.container).not.toHaveTextContent('Exporting...');
      expect(findButtonByText(handle.container, 'Export')).not.toBeDisabled();
      expect(anchorClickSpy).not.toHaveBeenCalled();

      // 2. The render rejects outright.
      mockToastError.mockClear();
      mockToPng.mockReset();
      mockToPng.mockRejectedValue(new Error('tainted canvas'));
      await clickElement(findButtonByText(handle.container, 'Export'));
      await flushPromises(20);
      expect(mockToastError).toHaveBeenCalledTimes(1);
      expect(handle.container).not.toHaveTextContent('Exporting...');
      expect(anchorClickSpy).not.toHaveBeenCalled();
    });
  });
});
