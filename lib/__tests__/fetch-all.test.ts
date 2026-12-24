import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchAll } from '@/lib/fetch-all';

describe('fetchAll', () => {
  beforeEach(() => { vi.restoreAllMocks(); });

  it('reads page after page until one is not full', async () => {
    const all = Array.from({ length: 2000 }, (_, id) => ({ id }));
    const page = vi.fn(async (from: number, to: number) => ({ data: all.slice(from, to + 1), error: null }));
    expect(await fetchAll(page, 'Nope.')).toEqual(all);
    // Exactly 2,000 rows: the third, empty page is what shows there are no more.
    expect(page.mock.calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it('gives an empty list for no rows', async () => {
    expect(await fetchAll(async () => ({ data: [], error: null }), 'Nope.')).toEqual([]);
    expect(await fetchAll(async () => ({ data: null, error: null }), 'Nope.')).toEqual([]);
  });

  it('never returns part of the rows: a failed page throws the plain message and logs the real one', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const page = async (from: number) => from
      ? { data: null, error: { message: 'relation "books" is locked' } }
      : { data: Array.from({ length: 1000 }, (_, id) => id), error: null };
    await expect(fetchAll(page, 'Could not read the books.')).rejects.toThrow(/^Could not read the books\.$/);
    expect(String(log.mock.calls[0])).toContain('is locked');
  });

  it('passes a cancelled request on as it is', async () => {
    const abort = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
    await expect(fetchAll(async () => ({ data: null, error: abort }), 'Nope.')).rejects.toBe(abort);
  });
});
