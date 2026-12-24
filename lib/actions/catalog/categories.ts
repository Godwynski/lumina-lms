'use server';

import { createSafeClient } from '@/lib/supabase/server';
import { unstable_cache } from 'next/cache';

/**
 * Fetches all inventory categories. Results are cached via Next.js unstable_cache.
 * @returns Array of categories.
 */
export const getCategories = async () => {
  return unstable_cache(
    async () => {
      const supabase = createSafeClient();
      const { data, error } = await supabase
        .from('categories')
        .select('id, name, slug, description, is_active, created_at')
        .order('name');
      if (error) throw new Error(error.message);
      return data;
    },
    ['catalog-categories'],
    { revalidate: 3600, tags: ['categories'] }
  )();
};

