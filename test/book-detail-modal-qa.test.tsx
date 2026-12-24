import { act, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookDetailModal } from '@/components/catalog/BookDetailModal';
import { StudentBookDetailClient } from '@/app/(authenticated)/student-catalog/[id]/StudentBookDetailClient';
import { StudentBookCard } from '@/components/library/StudentBookCard';
import { isOutOfService } from '@/components/catalog/types';
import type { Book } from '@/lib/types';

const { publicDetails, adminDetails, cancelReservation, toast } = vi.hoisted(() => ({
  publicDetails: vi.fn(), adminDetails: vi.fn(), cancelReservation: vi.fn(), toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/actions/catalog', () => ({ getBookPublicDetails: publicDetails, getBookAdminDetails: adminDetails, getCategories: async () => [] }));
vi.mock('@/lib/actions/reservations', () => ({ cancelReservation }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: vi.fn() }) }));

const baseBook = { id: 'b', title: 'Clean Systems', author: 'Martin', description: 'A book about systems.', dewey_decimal: '005.1', isbn: '978-1', tags: [], categories: null, section: null, location: null, cover_url: null };
const noHold = { hasReservation: false, isReady: false, queuePosition: null, holdExpiresAt: null, reservationId: null, nextAvailableDate: null };

let el: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  el = document.body.appendChild(document.createElement('div'));
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  vi.clearAllMocks();
});

describe('BookDetailModal (student)', () => {
  it('lists other shelves and register details, and says when a shelf is not recorded', async () => {
    const book = { ...baseBook, dewey_decimal: '004.22', author_number: 'H35', edition: 'Vol 1', publisher: 'Rex', copyright_text: 'n.d.', published_year: 1999, available_copies: 1, total_copies: 2 };
    publicDetails.mockResolvedValue({ book, availability: { ...noHold, otherPlaces: [{ section: 'Reference', location: 'R2', call_number: null }] } });
    await act(async () => root.render(<BookDetailModal bookId="b" open variant="student" onOpenChange={vi.fn()} />));
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog).toHaveTextContent('Shelf locationNot recorded');
    expect(dialog).not.toHaveTextContent('Main Floor');
    expect(dialog.querySelector('[aria-label="Other shelves"]')).toHaveTextContent('Reference · R2 · 004.22');
    for (const text of ['Call number004.22 H35', 'Edition or volumeVol 1', 'PublisherRex', 'Copyrightn.d.']) expect(dialog).toHaveTextContent(text);
    expect(dialog).not.toHaveTextContent('1999');
  });

  it('has no full-page link in the header and keeps the reservation action in the footer', async () => {
    publicDetails.mockResolvedValue({ book: { ...baseBook, section: 'General', location: 'Shelf A2', available_copies: 2, total_copies: 3 }, availability: noHold });
    await act(async () => root.render(<BookDetailModal bookId="b" open variant="student" onOpenChange={vi.fn()} />));
    const dialog = document.querySelector('[role="dialog"]')!;
    const footer = dialog.querySelector('footer');
    const header = dialog.querySelector('[data-slot="dialog-header"]');
    expect(header?.querySelector('[aria-label="Open full page"]')).toBeNull();
    expect(dialog.querySelector('a[href="/student-catalog/b"]')).toBeNull();
    expect(dialog.querySelector('[aria-label="Expand dialog"]')).toBeNull();
    expect(footer?.querySelector('a')).toBeNull();
    expect(footer).toHaveTextContent('Reserve for Pickup');
    expect(dialog.textContent?.match(/on shelf/gi)).toHaveLength(1);
    expect(dialog.querySelector('dl')).toHaveTextContent('Shelf locationShelf A2');
  });

  it('shows the return date with the waitlist action, then shows the queue position for an existing hold', async () => {
    const book = { ...baseBook, available_copies: 0, total_copies: 2 };
    publicDetails.mockResolvedValueOnce({ book, availability: { ...noHold, nextAvailableDate: '2027-01-15' } });
    await act(async () => root.render(<BookDetailModal bookId="b" open variant="student" onOpenChange={vi.fn()} />));
    expect(document.querySelector('footer')).toHaveTextContent('Join Waitlist');
    expect(document.querySelector('[role="dialog"]')).toHaveTextContent(/Expected return Jan.*15/i);

    publicDetails.mockResolvedValueOnce({ book, availability: { ...noHold, hasReservation: true, queuePosition: 2, reservationId: 'hold' } });
    await act(async () => root.render(<BookDetailModal bookId="other-book" open variant="student" onOpenChange={vi.fn()} />));
    expect(document.querySelector('[role="dialog"]')).toHaveTextContent('Queue position #2');
    expect(document.querySelector('footer')).toHaveTextContent('Cancel reservation');
    expect(document.querySelector('footer')).not.toHaveTextContent('Join Waitlist');
  });

  it('has no full-page link in the Inventory header', async () => {
    adminDetails.mockResolvedValue({ book: { ...baseBook, available_copies: 2, total_copies: 3 }, copies: [], queue: [] });
    await act(async () => root.render(<BookDetailModal bookId="b" open variant="super_admin" onOpenChange={vi.fn()} />));
    const dialog = document.querySelector('[role="dialog"]')!;
    const header = dialog.querySelector('[data-slot="dialog-header"]')!;
    expect(header.querySelector('[aria-label="Open full page"]')).toBeNull();
    expect(dialog.querySelector('a[href="/inventory/b"]')).toBeNull();
    expect(dialog.querySelector('[aria-label="Expand dialog"]')).toBeNull();
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(dialog).toHaveTextContent('Copies & acquisition');
    });
  });

  it('keeps a separate close action in the Inventory dialog', async () => {
    adminDetails.mockResolvedValue({ book: { ...baseBook, available_copies: 1, total_copies: 1 }, copies: [], queue: [] });
    const onOpenChange = vi.fn();
    await act(async () => root.render(<BookDetailModal bookId="b" open variant="super_admin" onOpenChange={onOpenChange} />));
    await act(async () => document.querySelector<HTMLButtonElement>('[data-slot="dialog-close"]')!.click());
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('shows the description and DDC, and closes on Escape after tabbing', async () => {
    publicDetails.mockResolvedValue({ book: { ...baseBook, available_copies: 2, total_copies: 3 }, availability: { ...noHold, outOfServiceCount: 0 } });
    const onOpenChange = vi.fn();
    await act(async () => root.render(<BookDetailModal bookId="b" open variant="student" onOpenChange={onOpenChange} />));
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog).toHaveTextContent('A book about systems.');
    expect(dialog).toHaveTextContent('005.1');
    expect(dialog).toHaveTextContent('Reserve for Pickup');

    const focused = (document.activeElement ?? dialog) as HTMLElement;
    await act(async () => {
      focused.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      (document.activeElement ?? dialog).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('marks a title whose only copies are in maintenance as temporarily unavailable, with no waitlist', async () => {
    publicDetails.mockResolvedValue({ book: { ...baseBook, available_copies: 0, total_copies: 1 }, availability: { ...noHold, outOfServiceCount: 1 } });
    await act(async () => root.render(<BookDetailModal bookId="b" open variant="student" onOpenChange={vi.fn()} />));
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog).toHaveTextContent('Temporarily Unavailable');
    expect(dialog).toHaveTextContent('0 borrowed');
    expect(dialog).toHaveTextContent('1 unavailable');
    expect(dialog).not.toHaveTextContent('Fully Borrowed');
    expect(dialog.querySelector('footer button')).toBeNull();
  });

  it('keeps the waitlist for a title with borrowed copies, and shows cancel for an existing hold on a maintenance-only title', async () => {
    publicDetails.mockResolvedValue({ book: { ...baseBook, available_copies: 0, total_copies: 2 }, availability: { ...noHold, outOfServiceCount: 1 } });
    await act(async () => root.render(<BookDetailModal bookId="b" open variant="student" onOpenChange={vi.fn()} />));
    expect(document.querySelector('[role="dialog"]')).toHaveTextContent('Join Waitlist');
    expect(document.querySelector('[role="dialog"]')).toHaveTextContent('Currently Unavailable');
  });
});

describe('Catalog book page', () => {
  it('shows a single shelf status alongside the book description, DDC and reservation action', async () => {
    const book = { ...baseBook, section: 'General', location: 'Shelf A2', available_copies: 2, total_copies: 3 };
    await act(async () => root.render(
      <Suspense fallback="Loading">
        <StudentBookDetailClient id="b" bookPromise={Promise.resolve(book)} availabilityPromise={Promise.resolve(noHold)} />
      </Suspense>
    ));
    expect(el.querySelector('h2')).toHaveTextContent('Clean Systems');
    expect(el.textContent?.match(/on shelf/gi)).toHaveLength(1);
    expect(el).toHaveTextContent('A book about systems.');
    expect(el).toHaveTextContent('005.1');
    expect(el.querySelector('dl')).toHaveTextContent('Shelf locationShelf A2');
    expect(el.querySelector('button')).toHaveAccessibleName('Reserve for Pickup');
  });
});

describe('Cancelling a reservation', () => {
  const book = { ...baseBook, available_copies: 0, total_copies: 2 };
  const held = { ...noHold, hasReservation: true, queuePosition: 2, reservationId: 'hold' };
  const views = {
    dialog: () => {
      publicDetails.mockResolvedValue({ book, availability: held });
      return <BookDetailModal bookId="b" open variant="student" onOpenChange={vi.fn()} />;
    },
    page: () => (
      <Suspense fallback="Loading">
        <StudentBookDetailClient id="b" bookPromise={Promise.resolve(book)} availabilityPromise={Promise.resolve(held)} />
      </Suspense>
    ),
  };

  it.each(['dialog', 'page'] as const)('reports a refused cancel as an error in the book %s, not as cancelled', async (view) => {
    cancelReservation.mockResolvedValue({ success: false, error: 'This hold was already picked up.' });
    const click = (label: RegExp) => act(async () =>
      [...document.querySelectorAll('button')].findLast((button) => label.test(button.textContent ?? ''))!.click());
    await act(async () => root.render(views[view]()));
    await click(/^Cancel reservation$/i);
    if (!cancelReservation.mock.calls.length) await click(/yes|cancel reservation/i);
    expect(cancelReservation).toHaveBeenCalledWith('hold');
    expect(toast.error.mock.calls.map(([message]) => message)).toEqual(['This hold was already picked up.']);
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe('isOutOfService', () => {
  it('is true only when nothing is on the shelf or borrowed', () => {
    expect(isOutOfService({ available_copies: 0, total_copies: 1 }, { outOfServiceCount: 1 })).toBe(true);
    expect(isOutOfService({ available_copies: 0, total_copies: 2 }, { outOfServiceCount: 1 })).toBe(false);
    expect(isOutOfService({ available_copies: 1, total_copies: 2 }, { outOfServiceCount: 1 })).toBe(false);
    expect(isOutOfService({ available_copies: 0, total_copies: 1 }, {})).toBe(false);
    expect(isOutOfService({ available_copies: 0, total_copies: 0 }, { outOfServiceCount: 0 })).toBe(true);
  });
});

describe('StudentBookCard', () => {
  const defaultCover = '/images/default-book-cover.webp';
  const remoteCover = 'https://covers.example.test/book.png';

  it('labels a title with zero remaining copies as unavailable and hides reservation entry', async () => {
    const book = { ...baseBook, available_copies: 0, total_copies: 0 } as unknown as Book;
    await act(async () => root.render(<StudentBookCard book={book} />));
    expect(el).toHaveTextContent('Unavailable');
    expect(el.querySelector('button[aria-label*="Reserve"]')).toBeNull();
    expect(el).not.toHaveTextContent('Join Queue');
  });

  async function renderCard(coverUrl: string | null) {
    const book = { ...baseBook, cover_url: coverUrl, available_copies: 1, total_copies: 1 } as unknown as Book;
    await act(async () => root.render(<StudentBookCard book={book} />));
  }

  async function loadCover(image: HTMLImageElement, width: number, height: number) {
    Object.defineProperties(image, {
      naturalWidth: { value: width },
      naturalHeight: { value: height },
    });
    await act(async () => image.dispatchEvent(new Event('load')));
  }

  function expectDefaultCover(image: HTMLImageElement) {
    const request = new URL(image.src);
    expect(request.pathname).toBe('/_next/image');
    expect(request.searchParams.get('url')).toBe(defaultCover);
    expect(image).toHaveAttribute('sizes', '64px');
  }

  it('loads a remote cover lazily and keeps it when it is a real image', async () => {
    await renderCard(remoteCover);
    const image = el.querySelector('img')!;
    expect(image).toHaveAttribute('src', remoteCover);
    expect(image).toHaveAttribute('alt', 'Cover of Clean Systems');
    expect(image).toHaveAttribute('loading', 'lazy');

    await loadCover(image, 300, 450);
    expect(el.querySelector('img')).toHaveAttribute('src', remoteCover);
  });

  it.each([null, '', '   '])('uses the local default for a missing or blank cover (%j)', async (coverUrl) => {
    await renderCard(coverUrl);
    const image = el.querySelector('img')!;
    expectDefaultCover(image);
    expect(image).toHaveAttribute('loading', 'lazy');

    await loadCover(image, 300, 450);
    expectDefaultCover(el.querySelector('img')!);
  });

  it('replaces a broken remote cover with the local default', async () => {
    await renderCard(remoteCover);
    await act(async () => el.querySelector('img')!.dispatchEvent(new Event('error')));
    expectDefaultCover(el.querySelector('img')!);
  });

  it.each([[1, 1], [1, 20], [20, 1]])('replaces a %i by %i remote image with the local default', async (width, height) => {
    await renderCard(remoteCover);
    await loadCover(el.querySelector('img')!, width, height);
    expectDefaultCover(el.querySelector('img')!);
  });

  it('keeps the book icon when the local default fails', async () => {
    await renderCard(null);
    const image = el.querySelector('img')!;
    expectDefaultCover(image);
    const coverFrame = image.parentElement!;

    await act(async () => image.dispatchEvent(new Event('error')));
    expect(coverFrame.querySelector('img')).toBeNull();
    expect(coverFrame.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument();
  });

  it('tries a replacement cover after an earlier URL fails', async () => {
    await renderCard(remoteCover);
    await act(async () => el.querySelector('img')!.dispatchEvent(new Event('error')));
    expectDefaultCover(el.querySelector('img')!);

    const replacementCover = 'https://covers.example.test/replacement.png';
    await renderCard(replacementCover);
    await loadCover(el.querySelector('img')!, 300, 450);
    expect(el.querySelector('img')).toHaveAttribute('src', replacementCover);
  });

  it('keeps the replacement when a blank earlier cover finishes decoding late', async () => {
    await renderCard(remoteCover);
    const image = el.querySelector('img')!;
    const decode = Promise.withResolvers<void>();
    Object.defineProperty(image, 'decode', { value: () => decode.promise });
    await loadCover(image, 1, 1);

    const replacementCover = 'https://covers.example.test/replacement.png';
    await renderCard(replacementCover);
    await act(async () => decode.resolve());
    expect(el.querySelector('img')).toHaveAttribute('src', replacementCover);
  });
});
