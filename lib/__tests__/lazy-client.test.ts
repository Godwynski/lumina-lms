import { expect, it, vi } from 'vitest';
import { loadClient } from '@/lib/supabase/lazy-client';

const load = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', async () => ({ createClient: await load() }));

it('fails while the download fails, then downloads once for everyone who asks', async () => {
  load.mockRejectedValueOnce(new Error('offline'));
  await expect(loadClient()).rejects.toThrow();

  const client = { auth: {} };
  load.mockResolvedValue(() => client);
  expect(await Promise.all([loadClient(), loadClient()])).toEqual([client, client]);
  expect(load).toHaveBeenCalledTimes(2);
});
