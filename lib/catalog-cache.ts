import { revalidateTag } from 'next/cache';

/**
 * Drops the cached catalog after a change, so the next page already shows the new titles and copy counts.
 * With the "max" profile the first visitor after a change would still get the old ones.
 */
export function refreshCatalog({ categories = false } = {}) {
  for (const tag of ['books', 'public-books', ...(categories ? ['categories'] : [])]) revalidateTag(tag, { expire: 0 });
}
