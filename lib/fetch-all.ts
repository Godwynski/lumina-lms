import { isAbortError } from '@/lib/error-utils';
import { logger } from '@/lib/logger';

const PAGE_SIZE = 1000; // The API returns at most 1,000 rows per request.

/**
 * Every row of a query, page by page. `page` builds the query again on each call and must sort it by a
 * unique column. `failure` is what the user sees; the database's own message goes to the log.
 */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  failure: string,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (isAbortError(error)) throw error;
    if (error) {
      logger.error('system', failure, { error: error.message });
      throw new Error(failure, { cause: error });
    }
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}
