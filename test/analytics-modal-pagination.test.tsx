import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { AnalyticsDetailModal } from '@/app/(authenticated)/analytics/AnalyticsDetailModal';
const { getDetail } = vi.hoisted(() => ({ getDetail: vi.fn() }));
vi.mock('@/lib/actions/analytics', () => ({ getAnalyticsDetail: getDetail }));
vi.mock('@/components/catalog/BookDetailModal', () => ({ BookDetailModal: () => null }));
vi.mock('@/components/common/BorrowerDetailsModal', () => ({ BorrowerDetailsModal: () => null }));
it('keeps close and pagination outside the scrolling records and loads the next page', async () => {
 (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
 const selection = { kind: 'hour' as const, key: '10 AM', title: 'Visits at 10 AM', from: '2026-11-01', to: '2026-11-13' };
 getDetail.mockImplementation(async (_selection, page) => ({ total: 21, rows: [{ id: String(page), occurred_at: '2026-11-12T02:00:00Z', borrower_name: null, borrower_id: null, book_id: null, status: 'CHECK_IN' }] }));
 const el = document.body.appendChild(document.createElement('div')); const root = createRoot(el);
 try {
  await act(async () => root.render(<AnalyticsDetailModal selection={selection} onClose={vi.fn()} />));
  expect(document.querySelector('[role="dialog"]')).toHaveTextContent('Nov 1, 2026 – Nov 13, 2026 · Manila time');
  const body = document.querySelector('[aria-label="Analytics records"]');
  expect(body).not.toBeNull();
  expect(body!.querySelector('button[aria-label="Next page"]')).toBeNull();
  const next = document.querySelector<HTMLButtonElement>('button[aria-label="Next page"]');
  expect(next).not.toBeNull();
  expect(document.querySelector('[role="dialog"] nav[aria-label="Pagination"]')).not.toBeNull();
  expect(document.querySelector('[role="dialog"]')).toHaveTextContent('1-20 of 21 records');
  await act(async () => next!.click());
  expect(getDetail).toHaveBeenLastCalledWith(selection, 2);
  expect(document.querySelector('[role="dialog"]')).toHaveTextContent('Page 2 of 2');
  expect(next).toBeDisabled();
 } finally { act(() => root.unmount()); el.remove(); }
});
it('names a single day once and counts a single record in the singular', async () => {
 (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
 getDetail.mockResolvedValue({ total: 1, rows: [{ id: '1', occurred_at: '2026-11-12T02:00:00Z', borrower_name: null, borrower_id: null, book_id: null, status: 'CHECK_IN' }] });
 const el = document.body.appendChild(document.createElement('div')); const root = createRoot(el);
 try {
  await act(async () => root.render(<AnalyticsDetailModal selection={{ kind: 'period', key: '', title: 'Borrowings · Nov 12', from: '2026-11-12', to: '2026-11-12' }} onClose={vi.fn()} />));
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(document.getElementById(dialog.getAttribute('aria-describedby')!)!.textContent).toBe('Nov 12, 2026 · Manila time');
  expect(document.querySelector('[aria-label="Analytics records"] p')!.textContent).toBe('1 record');
  expect(dialog).toHaveTextContent('of 1 record');
  expect(dialog).not.toHaveTextContent('1 records');
 } finally { act(() => root.unmount()); el.remove(); }
});
