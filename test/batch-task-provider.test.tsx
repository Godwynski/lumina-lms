import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BatchTaskProvider, useBatchTask } from '@/components/providers/BatchTaskProvider';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';

const { refresh, preferences } = vi.hoisted(() => ({ refresh: vi.fn(), preferences: { role: 'librarian', profile: { status: 'ACTIVE' } } }));
vi.mock('@/components/providers/PreferencesProvider', () => ({ usePreferences: () => preferences }));
vi.mock('next/navigation', () => { const router = { refresh }; return { useRouter: () => router }; });
vi.mock('sonner', () => ({ toast: { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));
let root: Root;
let host: HTMLDivElement;
let jobs: unknown[];
let fetchMock: ReturnType<typeof vi.fn>;
function Probe() {
  const task = useBatchTask();
  return <><button onClick={() => task.startISBNLookup(['9780743273565', '9780743273565'])}>Start test</button><span data-testid="processing">{String(task.isISBNProcessing)}</span></>;
}
const item = { id: 'item1', isbn: '9780743273565', book_id: 'book1', status: 'review', metadata_status: 'complete', cover_status: 'missing', title: 'Test book', attempts: 3, error: 'Cover unavailable', next_attempt_at: null };
// Never reached the catalog: the only kind of item that needs attention.
const failedItem = { ...item, id: 'failed1', isbn: '9780000000002', book_id: null, status: 'failed', metadata_status: 'missing', cover_status: 'missing', title: null, error: 'ISBN not found' };
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  preferences.role = 'librarian'; preferences.profile.status = 'ACTIVE';
  const storage = new Map<string, string>(); vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) });
  jobs = [{ id: 'job1', label: 'ISBN import', created_at: '2026-11-13', items: [failedItem] }];
  fetchMock = vi.fn(async (_url, options) => ({ ok: true, json: async () => options?.method === 'POST' ? { jobId: 'job1' } : { jobs } }));
  vi.stubGlobal('fetch', fetchMock);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
it('recovers a job with an unsaved book, offers retry, and dismisses without deleting the persistent job', async () => {
  jobs = [{ id: 'job1', label: 'ISBN import', created_at: '2026-11-13', items: [item, failedItem] }];
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  expect(host.textContent).toContain('Catalog import needs attention');
  expect(host.textContent).toContain('1 saved · 1 with default cover or missing details · 1 failed');
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Expand import details"]')!.click());
  expect(host.textContent).toContain('9780743273565 — Test book: saved. Uses the default cover.');
  expect(host.textContent).toContain('9780000000002: failed. ISBN not found');
  expect(host.textContent).toContain('Retry failed items');
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Dismiss completed import"]')!.click());
  expect(host.textContent).not.toContain('Catalog import needs attention');
  expect(localStorage.getItem('catalog-import-dismissed-job')).toBe('job1');
  expect(fetchMock.mock.calls.every(([, options]) => options?.method !== 'DELETE')).toBe(true);
});

it('counts a saved book without online details or a cover as complete, not as needing attention', async () => {
  vi.mocked(toast.success).mockClear(); vi.mocked(toast.warning).mockClear();
  jobs = [{ id: 'job1', label: 'ISBN import', items: [{ ...item, status: 'queued', cover_status: 'pending' }] }];
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  const noDetails = { ...item, id: 'item2', isbn: '9780062316097', title: 'Sapiens', metadata_status: 'missing', cover_status: 'complete', error: 'Some metadata is unavailable from online sources.' };
  jobs = [{ id: 'job1', label: 'ISBN import', items: [item, noDetails] }];
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(toast.success).toHaveBeenCalledWith('Catalog import complete: 2 books saved. Books without online details or covers use the default cover.');
  expect(toast.warning).not.toHaveBeenCalled();
  expect(host.textContent).toContain('Catalog import complete');
  expect(host.textContent).not.toContain('needs attention');
  expect(host.textContent).toContain('2 saved · 2 with default cover or missing details · 0 failed');
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Expand import details"]')!.click());
  expect(host.textContent).toContain('9780062316097 — Sapiens: saved. Some details were not found online; add them on the book page if needed.');
  expect(host.textContent).not.toContain('Sapiens: saved. Some details were not found online; add them on the book page if needed. Uses the default cover.');
  expect(host.textContent).not.toContain('Retry failed items');
  expect(host.querySelectorAll('li.text-destructive, li[class*="amber"]')).toHaveLength(0);
});

it('warns with the failed count when an import finishes with an unsaved book', async () => {
  vi.mocked(toast.success).mockClear(); vi.mocked(toast.warning).mockClear();
  jobs = [{ id: 'job1', label: 'ISBN import', items: [{ ...item, status: 'queued' }, { ...failedItem, status: 'queued' }] }];
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  jobs = [{ id: 'job1', label: 'ISBN import', items: [{ ...item, status: 'complete', cover_status: 'complete' }, failedItem] }];
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(toast.warning).toHaveBeenCalledWith('Catalog import finished: 1 saved, 1 could not be saved. Retry the failed item.');
  expect(toast.success).not.toHaveBeenCalled();
});

it('polls an unfinished job and stops polling once it finishes', async () => {
  jobs = [{ id: 'job1', label: 'ISBN import', items: [{ ...item, status: 'queued', cover_status: 'pending' }] }];
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  expect(host.querySelector('[data-testid="processing"]')).toHaveTextContent('true');
  expect(fetchMock.mock.calls.some(([url]) => url === '/api/catalog/import-jobs/process')).toBe(true);
  jobs = [{ id: 'job1', label: 'ISBN import', items: [{ ...item, status: 'complete', cover_status: 'complete' }] }];
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(host.textContent).toContain('Catalog import complete');
  expect(host.querySelector('[data-testid="processing"]')).toHaveTextContent('false');
  const count = fetchMock.mock.calls.length;
  await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
  expect(fetchMock).toHaveBeenCalledTimes(count);
});

it('keeps a job already completed before the page opened out of the global banner and toast', async () => {
  vi.mocked(toast.success).mockClear();
  jobs = [{ id: 'job1', label: 'ISBN import', items: [{ ...item, status: 'complete', cover_status: 'complete' }] }];
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  expect(host.querySelector('aside')).toBeNull();
  expect(toast.success).not.toHaveBeenCalled();
  expect(host.querySelector('[data-testid="processing"]')).toHaveTextContent('false');
});



it('shows provider waiting time instead of an active spinner and wakes when the retry is due', async () => {
  vi.setSystemTime(new Date('2026-11-13T03:30:00Z'));
  jobs = [{ id: 'job1', label: 'ISBN import', items: [{ ...item, status: 'retry', next_attempt_at: '2026-11-13T03:30:06Z', cover_status: 'complete' }] }];
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  expect(host.textContent).toContain('Waiting for provider');
  expect(host.textContent).toContain('Manila time');
  expect(host.querySelector('.animate-spin')).toBeNull();
  const wakes = () => fetchMock.mock.calls.filter(([url]) => url === '/api/catalog/import-jobs/process').length;
  const before = wakes();
  await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
  expect(host.textContent).not.toContain('Waiting for provider');
  expect(host.textContent).toContain('Catalog import in progress');
  expect(wakes()).toBeGreaterThan(before);
});

it('hides a waiting import across refreshes while the saved job continues', async () => {
  vi.setSystemTime(new Date('2026-11-13T03:30:00Z'));
  jobs = [{ id: 'job1', label: 'ISBN import', items: [failedItem, { ...item, id: 'waiting', status: 'retry', next_attempt_at: '2026-11-13T04:06:00Z' }] }];
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Expand import details"]')!.click());
  expect(Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Retry failed items')).toBeEnabled();
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Hide import progress"]')!.click());
  expect(host.querySelector('aside')).toBeNull();
  expect(host.querySelector('[data-testid="processing"]')).toHaveTextContent('true');
  expect(localStorage.getItem('catalog-import-dismissed-job')).toBe('job1');
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(host.querySelector('aside')).toBeNull();
  act(() => root.unmount());
  root = createRoot(host);
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  expect(host.querySelector('aside')).toBeNull();
  expect(host.querySelector('[data-testid="processing"]')).toHaveTextContent('true');
  expect(fetchMock.mock.calls.every(([, options]) => options?.method !== 'DELETE')).toBe(true);
});

it('sends retries to the server without importing books again in the browser', async () => {
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Expand import details"]')!.click());
  const retry = Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Retry failed items')!;
  await act(async () => retry.click());
  expect(fetchMock.mock.calls.some(([url, options]) => url === '/api/catalog/import-jobs' && options?.body === JSON.stringify({ retryJobId: 'job1' }))).toBe(true);
});
it('queues duplicate entries intact with a request id', async () => {
  jobs = [];
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  await act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Start test')!.click());
  const call = fetchMock.mock.calls.find(([url, options]) => url === '/api/catalog/import-jobs' && options?.method === 'POST');
  expect(JSON.parse(call![1].body)).toEqual({ isbns: ['9780743273565', '9780743273565'], requestId: expect.any(String), addToExisting: false });
});

it.each(['patron', 'library_staff'])('does not fetch, poll, or submit imports for %s', async role => {
  preferences.role = role;
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  await act(async () => Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Start test')!.click());
  await act(async () => { window.dispatchEvent(new Event('focus')); await vi.advanceTimersByTimeAsync(6000); });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(host.querySelector('[data-testid="processing"]')).toHaveTextContent('false');
  expect(host.querySelector('aside')).toBeNull();
});
it('clears cached staff jobs and stops polling after demotion', async () => {
  jobs = [{ id: 'job1', label: 'ISBN import', items: [{ ...item, status: 'queued' }] }];
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  expect(host.querySelector('aside')).not.toBeNull();
  preferences.role = 'patron';
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  const count = fetchMock.mock.calls.length;
  await act(async () => { window.dispatchEvent(new Event('focus')); await vi.advanceTimersByTimeAsync(6000); });
  expect(fetchMock).toHaveBeenCalledTimes(count);
  expect(host.querySelector('aside')).toBeNull();
  expect(host.querySelector('[data-testid="processing"]')).toHaveTextContent('false');
});
it('does not load jobs for an inactive librarian', async () => {
  preferences.profile.status = 'SUSPENDED';
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  expect(fetchMock).not.toHaveBeenCalled();
});

it('ignores a staff request that finishes after demotion', async () => {
  let finish: (value: unknown) => void = () => {};
  fetchMock.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  preferences.role = 'patron';
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  await act(async () => finish({ ok: true, json: async () => ({ jobs }) }));
  expect(host.querySelector('aside')).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it('shows the title for spreadsheet enrichment without an ISBN', async () => {
  jobs = [{ id: 'job1', label: 'Spreadsheet enrichment', items: [{ ...item, isbn: null }, { ...failedItem, isbn: null, title: 'Unsaved title' }] }];
  await act(async () => root.render(<BatchTaskProvider><Probe /></BatchTaskProvider>));
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Expand import details"]')!.click());
  expect(host.textContent).toContain('Test book: saved. Uses the default cover.');
  expect(host.textContent).toContain('Unsaved title: failed. ISBN not found');
  expect(host.textContent).not.toContain('null');
});

function pointerDown(target: Element) { act(() => { target.dispatchEvent(new Event('pointerdown', { bubbles: true })); }); }

it.each(['dialog', 'sheet'] as const)('keeps the import panel usable while a %s is open, and outside clicks still close it', async (kind) => {
  const onOpenChange = vi.fn();
  const modal = kind === 'dialog'
    ? <Dialog open onOpenChange={onOpenChange}><DialogContent aria-describedby={undefined}><DialogTitle>Edit book</DialogTitle></DialogContent></Dialog>
    : <Sheet open onOpenChange={onOpenChange}><SheetContent aria-describedby={undefined}><SheetTitle>Filters</SheetTitle></SheetContent></Sheet>;
  await act(async () => root.render(<BatchTaskProvider><div data-testid="page">page</div>{modal}</BatchTaskProvider>));
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  const panel = host.querySelector('aside[aria-label="Catalog import progress"]')!;
  expect(panel).toHaveAttribute('data-floating-panel');
  expect(panel.className).toContain('pointer-events-auto');
  const expand = panel.querySelector<HTMLButtonElement>('[aria-label="Expand import details"]')!;
  pointerDown(expand);
  await act(async () => expand.click());
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain(kind === 'dialog' ? 'Edit book' : 'Filters');
  expect(host.textContent).toContain('9780000000002: failed. ISBN not found');
  pointerDown(host.querySelector('[data-testid="page"]')!);
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("still runs a dialog's own outside-click handler when the import panel is clicked", async () => {
  const onInteractOutside = vi.fn((event: Event) => event.preventDefault());
  await act(async () => root.render(<BatchTaskProvider><Dialog open><DialogContent aria-describedby={undefined} onInteractOutside={onInteractOutside}><DialogTitle>Batch</DialogTitle></DialogContent></Dialog></BatchTaskProvider>));
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  pointerDown(host.querySelector('[aria-label="Expand import details"]')!);
  expect(onInteractOutside).toHaveBeenCalledTimes(1);
});
