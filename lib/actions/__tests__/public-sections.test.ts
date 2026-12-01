import { expect, it, vi } from 'vitest';
import { createMockSupabaseClient } from '@/test/mocks/supabase';

const server = createMockSupabaseClient();
vi.mock('@/lib/supabase/server', () => ({ createSafeClient: () => server.client }));
// Like Next's cache: keeps a resolved value, never a thrown error.
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => Promise<unknown>) => {
    let saved: Promise<unknown> | undefined;
    return async () => {
      saved ??= fn();
      try { return await saved; } catch (error) { saved = undefined; throw error; }
    };
  },
}));

import { getSectionsCached } from '@/lib/actions/public-catalog';

it('hides the Section filter when the read fails, without remembering the failure', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  server.setRpcResponse(null, { message: 'function missing' }, 'book_sections');
  expect(await getSectionsCached()).toEqual([]);
  expect(warn).toHaveBeenCalledWith(expect.any(String), 'function missing');
  server.setRpcResponse([{ section: 'Filipiniana' }, { section: 'Reference' }], null, 'book_sections');
  expect(await getSectionsCached()).toEqual(['Filipiniana', 'Reference']);
  server.setRpcResponse(null, { message: 'down' }, 'book_sections');
  expect(await getSectionsCached()).toEqual(['Filipiniana', 'Reference']);
  warn.mockRestore();
});
