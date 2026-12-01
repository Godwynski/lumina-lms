import { getBooks, getCategories } from '@/lib/actions/catalog';
import { Suspense } from 'react';
import { getSectionsCached } from '@/lib/actions/public-catalog';
import { getMe } from '@/lib/auth-helpers';
import { isStaff } from '@/lib/auth/permissions';
import { redirect } from 'next/navigation';
import { LiveActivityTicker } from '@/components/dashboard/LiveActivityTicker';
import { CatalogContent, CatalogSkeleton } from './CatalogContent';
import { parseBookSort } from '@/lib/catalog-sort';

export const metadata = {
  title: 'Inventory',
  description: 'Manage physical book inventory and resources.',
};

export default function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string; stock?: string; categoryId?: string; status?: string; sort?: string; section?: string; shelf?: string }>;
}) {
  return (
    <>
      <LiveActivityTicker />
      <Suspense fallback={<CatalogSkeleton />}>
        <InventoryDataWrapper searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function InventoryDataWrapper({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string; stock?: string; categoryId?: string; status?: string; sort?: string; section?: string; shelf?: string }>;
}) {
  const me = await getMe();
  if (!me) {
    redirect('/');
  }

  const role = me.role;
  const hasInventoryAccess = role === 'library_staff'
    ? me.profile?.permissions?.manage_inventory === true
    : true;

  const isStaffUser = isStaff(role, me.profile) && hasInventoryAccess;

  if (!isStaffUser) {
    redirect('/dashboard');
  }

  const params = await searchParams;
  const page = parseInt(params.page || '1', 10);
  const q = params.q || '';
  const stock = params.stock || 'all';
  const categoryId = params.categoryId || '';
  const status = (params.status?.toUpperCase() as 'ACTIVE' | 'ARCHIVED' | 'ALL') || 'ACTIVE';

  const categoriesPromise = getCategories();
  const sectionsPromise = getSectionsCached();
  // The Sort dropdown's choice wins; otherwise searches rank by best match.
  const hasQuery = q.trim().length > 0;
  const sort = parseBookSort(params.sort, hasQuery) ?? (hasQuery ? 'relevance' : 'newest');
  const dataPromise = getBooks(q, categoryId || undefined, page, 12, sort, status, { section: params.section, location: params.shelf });

  return (
    <CatalogContent
      dataPromise={dataPromise}
      categories={await categoriesPromise}
      sections={await sectionsPromise}
      page={page}
      q={q}
      stock={stock}
      categoryId={categoryId}
      canManage={role === 'super_admin' || role === 'librarian'}
    />
  );
}
