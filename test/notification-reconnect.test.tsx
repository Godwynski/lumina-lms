import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useNotifications } from '@/hooks/use-notifications';
import { createMockSupabaseClient } from '@/test/mocks/supabase';
import { liveSocket, withLive } from './helpers/realtime';
const { getClient } = vi.hoisted(() => ({ getClient: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ createClient: getClient }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
it('reloads notifications on subscription and deduplicates realtime inserts', async () => {
 (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
 const helper = createMockSupabaseClient();
 helper.auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'student' } } } });
 helper.setTableResponse('notifications', [], null, 0);
 getClient.mockReturnValue({ ...helper.client, channel: liveSocket.channel, removeChannel: liveSocket.removeChannel });
 function Probe() { const { notifications } = useNotifications(); return <span>{notifications.length}</span>; }
 const el = document.body.appendChild(document.createElement('div')); const root = createRoot(el);
 try {
   await act(async () => root.render(withLive(<Probe />, { userId: 'student', isStaff: false })));
   await vi.waitFor(() => expect(liveSocket.channels.size).toBe(2));
   const row = { id: 'n1', user_id: 'student', title: 'Notice', content: 'Message', is_read: false };
   helper.setTableResponse('notifications', [row], null, 1);
   await liveSocket.join();
   expect(el).toHaveTextContent('1');
   await liveSocket.send('lumina:user:student', 'notifications', 'INSERT', [row]);
   expect(el).toHaveTextContent('1');
   // A row for someone else on the same message is ignored.
   await liveSocket.send('lumina:user:student', 'notifications', 'INSERT', [{ ...row, id: 'x', user_id: 'other' }]);
   expect(el).toHaveTextContent('1');
   helper.setTableResponse('notifications', [row, { ...row, id: 'n2' }], null, 2);
   await act(async () => window.dispatchEvent(new Event('focus')));
   expect(el).toHaveTextContent('2');
   await liveSocket.send('lumina:user:student', 'notifications', 'DELETE', [{ ...row, id: 'n2' }]);
   expect(el).toHaveTextContent('1');
 } finally { act(() => root.unmount()); el.remove(); }
});
