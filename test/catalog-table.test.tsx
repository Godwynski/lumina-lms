import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderClient, cleanupClients } from './helpers/render';
import type { ReservationInfo } from '@/components/common/ReserveTitleButton';
import { CatalogTable } from '@/components/library/CatalogTable';
import type { Book } from '@/lib/types';
import styles from '@/components/library/CatalogTable.module.css';

vi.mock('@/lib/actions/reservations', () => ({ getBookAvailabilityStatus: vi.fn(), cancelReservation: vi.fn() }));
vi.mock('@/lib/actions/catalog', () => ({ getBookPublicDetails: vi.fn(() => new Promise(() => {})), getBookAdminDetails: vi.fn(), getCategories: async () => [] }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: vi.fn() }) }));

const book = (over: Partial<Book>): Book => ({
  id: 'b1', title: 'Clean Code', author: 'Robert Martin', isbn: '978-1', available_copies: 2, total_copies: 3,
  categories: null, section: null, location: null, cover_url: null, tags: [],
  ...over,
} as Book);

const render = (books: Book[], reserved = new Map<string, ReservationInfo>()) =>
  renderClient(<CatalogTable books={books} reservedBooksMap={reserved} onReserveSuccess={vi.fn()} onCancelSuccess={vi.fn()} />);

const mobileRows = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[role="button"][tabindex="0"]')];

afterEach(() => cleanupClients());

describe('CatalogTable desktop layout', () => {
  it('keeps the Copies header compact and centers counts while preserving sorting', async () => {
    const onToggle = vi.fn();
    const { container } = await renderClient(
      <CatalogTable
        books={[
          book({ available_copies: 0, total_copies: 1 }),
          book({ id: 'b2', available_copies: 100, total_copies: 150 }),
        ]}
        reservedBooksMap={new Map()}
        onReserveSuccess={vi.fn()}
        onCancelSuccess={vi.fn()}
        columnSort={(column) => column === 'availability' ? { direction: 'asc', onToggle } : undefined}
      />
    );
    const sortButton = container.querySelector<HTMLButtonElement>('table button[aria-label="Sort by Copies (ascending)"]')!;
    const header = sortButton.closest('th')!;
    expect(sortButton).toHaveTextContent(/^Copies$/);
    expect(header).toHaveAttribute('aria-sort', 'ascending');
    expect(header).toHaveClass('w-px', 'text-center');
    const counts = [...container.querySelectorAll<HTMLTableRowElement>('tbody tr')].map((row) => row.cells[header.cellIndex]);
    expect(counts.map((cell) => cell.textContent)).toEqual(['Out of Stock', '100 / 150']);
    expect(counts[0]).toHaveClass('text-center');
    expect(counts[1]).toHaveClass('text-center');
    expect(counts[0].querySelector('[title]')).toHaveAttribute('title', '0 available of 1 total');
    await act(async () => sortButton.click());
    expect(onToggle).toHaveBeenCalledOnce();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('keeps a dated pickup status on one line in the action column', async () => {
    const reserved = new Map<string, ReservationInfo>([
      ['b1', { status: 'READY', queuePosition: 1, holdExpiresAt: '2026-12-03T16:00:00Z' }],
    ]);
    const { container } = await render([book({ available_copies: 0, total_copies: 1 })], reserved);
    const status = container.querySelector('table tbody [role="status"]')!;
    expect(status).toHaveTextContent('Ready (until Dec 4)');
    expect(status).toHaveClass('whitespace-nowrap');
    expect(status.closest('td')?.querySelector('button')).toBeNull();
  });
});

describe('CatalogTable phone layout', () => {
  it('renders one compact row per book with title, author and copies, without the labelled field grid', async () => {
    const { container } = await render([book({}), book({ id: 'b2', title: 'Refactoring', author: 'Fowler', available_copies: 0, total_copies: 1 })]);
    const rows = mobileRows(container);
    expect(rows).toHaveLength(2);
    expect(rows[0].parentElement).toHaveClass(styles.compact);
    const table = container.querySelector('table')!;
    expect(table).toHaveClass(styles.table);
    const catalogContainer = table.closest(`.${styles.viewport}`);
    expect(catalogContainer).not.toBeNull();
    expect(rows[0].closest(`.${styles.viewport}`)).toBe(catalogContainer);
    expect(rows[0]).toHaveTextContent('Clean Code');
    expect(rows[0]).toHaveTextContent('Robert Martin');
    expect(rows[0]).toHaveTextContent('2 / 3');
    expect(rows[1]).toHaveTextContent('Out of Stock');
    expect(rows[1]).not.toHaveTextContent('0 / 1');
    expect(rows[1].querySelector('.bg-destructive')).toHaveTextContent('Out of Stock');
    expect(rows[0].querySelector('.bg-secondary')).toHaveTextContent('2 / 3');
    expect(rows[0]).not.toHaveTextContent('Out of Stock');
    expect(rows[0].querySelector('.grid-cols-2')).toBeNull();
    expect(rows[0]).not.toHaveTextContent('ISBN');
  });

  it('keeps the reserve button out of phone rows but in the desktop table', async () => {
    const { container } = await render([book({})]);
    expect(mobileRows(container)[0].querySelector('button')).toBeNull();
    const desktopButton = container.querySelector('table button')!;
    expect(desktopButton).toHaveTextContent('Reserve for Pickup');
    expect(desktopButton).toHaveClass('h-8', 'text-xs');
    expect(desktopButton).not.toHaveClass('min-h-11');
  });

  it('shows the hold state on a phone row: Ready or queue position', async () => {
    const reserved = new Map<string, ReservationInfo>([
      ['b1', { status: 'READY', queuePosition: 1 }],
      ['b2', { status: 'ACTIVE', queuePosition: 4 }],
    ]);
    const { container } = await render([book({}), book({ id: 'b2', title: 'Refactoring', available_copies: 0 })], reserved);
    const [ready, queued] = mobileRows(container);
    expect(ready.querySelector('.status-success')).toHaveTextContent('Ready');
    expect(queued).toHaveTextContent('#4');
    const desktopRow = container.querySelector('table tbody tr');
    expect(desktopRow?.querySelector('td:first-child')).not.toHaveTextContent('Ready');
    expect(desktopRow?.querySelector('[role="status"]')).toHaveTextContent('Ready for Pickup');
  });

  it('opens the book dialog when a phone row is tapped', async () => {
    const { container } = await render([book({})]);
    await act(async () => mobileRows(container)[0].click());
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('opens the book dialog from the keyboard', async () => {
    const { container } = await render([book({})]);
    await act(async () => {
      mobileRows(container)[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('labels a title with no copies and no hold as Unavailable in the desktop table', async () => {
    const { container } = await render([book({ available_copies: 0, total_copies: 0 })]);
    expect(container.querySelector('table')).toHaveTextContent('Unavailable');
    expect(container.querySelector('table button')).toBeNull();
  });
});
