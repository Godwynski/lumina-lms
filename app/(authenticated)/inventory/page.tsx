import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getBooks, getCategories } from '@/lib/actions/catalog';
import { getSectionsCached } from '@/lib/actions/public-catalog';
import { getMe } from '@/lib/auth-helpers';
import { LiveActivityTicker } from '@/components/dashboard/LiveActivityTicker';
import { ModernInventoryClient } from '@/components/inventory/ModernInventoryClient';
import { parseBookSort } from '@/lib/catalog-sort';
import { parsePage } from '@/lib/utils';
import CatalogSkeleton from './loading';

export const metadata = {
  title: 'Inventory',
  description: 'Manage physical book inventory and resources.',
};

type InventorySearchParams = Promise<{ page?: string; q?: string; categoryId?: string; status?: string; sort?: string; section?: string; shelf?: string }>;

export default function InventoryPage({ searchParams }: { searchParams: InventorySearchParams }) {
  return (
    <>
      <LiveActivityTicker />
      <Suspense fallback={<CatalogSkeleton />}>
        <InventoryLoader searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function InventoryLoader({ searchParams }: { searchParams: InventorySearchParams }) {
  const me = await getMe();
  if (!me) redirect('/');
  if (!me.hasPermission('manage_inventory')) redirect('/dashboard');

  const params = await searchParams;
  const q = params.q || '';
  const status = (params.status?.toUpperCase() as 'ACTIVE' | 'ARCHIVED' | 'ALL') || 'ACTIVE';
  // The Sort dropdown's choice wins; otherwise searches rank by best match.
  const hasQuery = q.trim().length > 0;
  const sort = parseBookSort(params.sort, hasQuery) ?? (hasQuery ? 'relevance' : 'newest');

  const [books, categories, sections] = await Promise.all([
    getBooks(q, params.categoryId || undefined, parsePage(params.page), 12, sort, status, { section: params.section, location: params.shelf }),
    getCategories(),
    getSectionsCached(),
  ]);

  return (
    <ModernInventoryClient
      books={books.data}
      totalItems={books.count}
      categories={categories}
      sections={sections}
      canManage={me.role !== 'library_staff'}
    />
  );
}
