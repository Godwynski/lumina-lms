import * as React from 'react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderClient } from './helpers/render';
import { createLiveSocket, withLive } from './helpers/realtime';
import { createCoalescedRunner } from '@/lib/coalesced-runner';

const nav = vi.hoisted(() => ({ refresh: vi.fn() }));
const live = vi.hoisted(() => ({ socket: null as unknown as ReturnType<typeof import('./helpers/live-socket').createLiveSocket> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: nav.refresh }) }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => live.socket }));

import { useLiveChanges, useLiveRefresh, rowsHave, REFRESH_WAIT_MS, type LiveChange } from '@/components/providers/RealtimeProvider';

function Listener({ tables, onChange }: { tables: string[]; onChange: (c: LiveChange) => void }) {
  useLiveChanges(tables, onChange);
  return null;
}
function Refresher({ tables, matches }: { tables: string[]; matches?: (c: LiveChange) => boolean }) {
  useLiveRefresh(tables, matches);
  return null;
}

const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('RealtimeProvider', () => {
  beforeEach(() => {
    live.socket = createLiveSocket();
    nav.refresh.mockClear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    setHidden(false);
  });

  it('joins private catalog and own-user topics for a patron, plus the staff topic for staff', async () => {
    const patron = await renderClient(withLive(<div />, { userId: 'p1', isStaff: false }));
    expect([...live.socket.channels.keys()]).toEqual(['lumina:catalog', 'lumina:user:p1']);
    expect(live.socket.channel).toHaveBeenCalledWith('lumina:catalog', { config: { private: true } });
    patron.unmount();
    expect(live.socket.channels.size).toBe(0);

    await renderClient(withLive(<div />, { userId: 's1', isStaff: true }));
    expect([...live.socket.channels.keys()]).toEqual(['lumina:catalog', 'lumina:user:s1', 'lumina:staff']);
  });

  it('opens no connection when the page closes before the client has loaded', async () => {
    const view = await renderClient(<div />);
    // Mount and unmount inside one act, before the client's download can finish.
    await act(async () => {
      void view.rerender(withLive(<div />));
      void view.rerender(<div />);
    });
    expect(live.socket.channels.size).toBe(0);
  });

  it('delivers a message only to listeners of that table, with its op and rows', async () => {
    const books = vi.fn();
    const borrows = vi.fn();
    await renderClient(withLive(<><Listener tables={['books']} onChange={books} /><Listener tables={['borrowing_records']} onChange={borrows} /></>));
    await live.socket.send('lumina:catalog', 'books', 'INSERT', [{ id: 'b1', title: 'Noli' }]);
    expect(books).toHaveBeenCalledWith({ table: 'books', op: 'INSERT', rows: [{ id: 'b1', title: 'Noli' }] });
    expect(borrows).not.toHaveBeenCalled();
  });

  it('treats a malformed payload as an update with no rows instead of crashing', async () => {
    const books = vi.fn();
    await renderClient(withLive(<Listener tables={['books']} onChange={books} />));
    await act(async () => { live.socket.channels.get('lumina:catalog')!.handler!({ event: 'books', payload: null }); });
    expect(books).toHaveBeenCalledWith({ table: 'books', op: 'UPDATE', rows: [] });
  });

  it('merges a burst of changes from several screens into one page refresh', async () => {
    await renderClient(withLive(<><Refresher tables={['books']} /><Refresher tables={['borrowing_records', 'book_copies']} /></>));
    await live.socket.send('lumina:staff', 'borrowing_records', 'INSERT');
    await live.socket.send('lumina:catalog', 'book_copies', 'UPDATE');
    await live.socket.send('lumina:catalog', 'books', 'UPDATE');
    expect(nav.refresh).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(REFRESH_WAIT_MS); });
    expect(nav.refresh).toHaveBeenCalledTimes(1);

    await live.socket.send('lumina:catalog', 'books', 'UPDATE');
    await act(async () => { vi.advanceTimersByTime(REFRESH_WAIT_MS); });
    expect(nav.refresh).toHaveBeenCalledTimes(2);
  });

  it('refreshes only for rows the screen shows when a matcher is given', async () => {
    await renderClient(withLive(<Refresher tables={['profiles']} matches={(c) => rowsHave(c, 'id', 'u-9')} />));
    await live.socket.send('lumina:staff', 'profiles', 'UPDATE', [{ id: 'someone-else' }]);
    await act(async () => { vi.advanceTimersByTime(REFRESH_WAIT_MS); });
    expect(nav.refresh).not.toHaveBeenCalled();
    await live.socket.send('lumina:staff', 'profiles', 'UPDATE', [{ id: 'u-9' }]);
    await act(async () => { vi.advanceTimersByTime(REFRESH_WAIT_MS); });
    expect(nav.refresh).toHaveBeenCalledTimes(1);
  });

  it('skips the first join but refreshes after a reconnect, when changes may have been missed', async () => {
    const seen = vi.fn();
    await renderClient(withLive(<><Refresher tables={['books']} /><Listener tables={['notifications']} onChange={seen} /></>));
    await live.socket.join();
    await act(async () => { vi.advanceTimersByTime(REFRESH_WAIT_MS); });
    expect(nav.refresh).not.toHaveBeenCalled();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenLastCalledWith({ table: '*', op: 'RESYNC', rows: [], initial: true });

    await live.socket.join();
    await act(async () => { vi.advanceTimersByTime(REFRESH_WAIT_MS); });
    expect(nav.refresh).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenLastCalledWith({ table: '*', op: 'RESYNC', rows: [], initial: false });
  });

  it('does not refresh a hidden tab, and catches up once when it becomes visible', async () => {
    await renderClient(withLive(<Refresher tables={['books']} />));
    setHidden(true);
    await live.socket.send('lumina:catalog', 'books', 'UPDATE');
    await act(async () => { vi.advanceTimersByTime(REFRESH_WAIT_MS * 3); });
    expect(nav.refresh).not.toHaveBeenCalled();
    await act(async () => { setHidden(false); });
    expect(nav.refresh).toHaveBeenCalledTimes(1);
  });

  it('stops delivering to a screen once it unmounts', async () => {
    const books = vi.fn();
    function Toggle({ on }: { on: boolean }) {
      return withLive(on ? <Listener tables={['books']} onChange={books} /> : <div />);
    }
    const view = await renderClient(<Toggle on />);
    await view.rerender(<Toggle on={false} />);
    await live.socket.send('lumina:catalog', 'books', 'UPDATE');
    expect(books).not.toHaveBeenCalled();
  });

  it('hooks are harmless outside the provider (public pages)', async () => {
    const books = vi.fn();
    await renderClient(<><Listener tables={['books']} onChange={books} /><Refresher tables={['books']} /></>);
    expect(live.socket.channel).not.toHaveBeenCalled();
  });
});

describe('createCoalescedRunner', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs at most once per window however often it is scheduled', async () => {
    const task = vi.fn();
    const runner = createCoalescedRunner(task, 100);
    for (let i = 0; i < 20; i++) runner.schedule();
    await vi.advanceTimersByTimeAsync(99);
    expect(task).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(task).toHaveBeenCalledTimes(1);
    runner.schedule();
    await vi.advanceTimersByTimeAsync(100);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('never overlaps a slow run: what falls due meanwhile runs once, right after it', async () => {
    const slow = Promise.withResolvers<void>();
    const task = vi.fn<() => Promise<void>>().mockReturnValueOnce(slow.promise).mockResolvedValue(undefined);
    const runner = createCoalescedRunner(task, 100);
    for (let i = 0; i < 4; i++) {
      runner.schedule();
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(task).toHaveBeenCalledTimes(1);
    slow.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(task).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(500);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('cancel during a slow run drops the run that was waiting for it', async () => {
    const slow = Promise.withResolvers<void>();
    const task = vi.fn(() => slow.promise);
    const runner = createCoalescedRunner(task, 100);
    runner.schedule();
    await vi.advanceTimersByTimeAsync(100);
    runner.schedule();
    await vi.advanceTimersByTimeAsync(100);
    runner.cancel();
    slow.resolve();
    await vi.advanceTimersByTimeAsync(500);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('cancel drops a pending run and stops watching the tab', () => {
    const task = vi.fn();
    const runner = createCoalescedRunner(task, 100);
    runner.schedule();
    runner.cancel();
    vi.advanceTimersByTime(500);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(task).not.toHaveBeenCalled();
  });

  it('works without a document (server render)', () => {
    const task = vi.fn();
    const runner = createCoalescedRunner(task, 10, null);
    runner.schedule();
    vi.advanceTimersByTime(10);
    expect(task).toHaveBeenCalledTimes(1);
  });
});
