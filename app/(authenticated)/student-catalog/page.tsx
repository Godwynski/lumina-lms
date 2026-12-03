import { Suspense } from 'react';
import CatalogSkeletonView from './loading';
import { getPublicBooksCached, getCategoriesCached, getSectionsCached } from '@/lib/actions/public-catalog';
import { getMyReservations } from '@/lib/actions/reservations';
import { StudentCatalogClient } from './StudentCatalogClient';
import { parseBookSort } from '@/lib/catalog-sort';
import { getCatalogPageSize } from '@/lib/catalog-page-size';

type CatalogSearchParams = {
  q?: string;
  category?: string;
  section?: string;
  available?: string;
  page?: string;
  perPage?: string | string[];
  sort?: string;
};


export const metadata = {
  title: 'Catalog',
  description: 'Browse the library catalog and check real-time availability.',
};

// Synchronous page shell — responds immediately.
export default function StudentCatalogPage({
  searchParams,
}: {
  searchParams: Promise<CatalogSearchParams>;
}) {
  return (
    <Suspense fallback={<CatalogSkeletonView />}>
      <StudentCatalogLoader searchParams={searchParams} />
    </Suspense>
  );
}

// Awaits only the URL search params (no network) then fires all data
// fetches concurrently as non-blocking promises passed to the client.
async function StudentCatalogLoader({
  searchParams,
}: {
  searchParams: Promise<CatalogSearchParams>;
}) {
  // Only awaiting URL params — this is synchronous from Next.js's perspective
  const params = await searchParams;
  const q = params.q || '';
  const categoryId = params.category || '';
  const section = params.section || '';
  const availableOnly = params.available === 'true';
  const page = parseInt(params.page || '1', 10);
  // The Sort dropdown's choice wins; otherwise searches rank by best match.
  const hasQuery = q.trim().length > 0;
  const sortBy = parseBookSort(params.sort, hasQuery) ?? (hasQuery ? 'relevance' : 'newest');
  const pageSize = getCatalogPageSize(Array.isArray(params.perPage) ? params.perPage[0] : params.perPage);

  // All of these fire concurrently — none are awaited here
  const booksPromise = getPublicBooksCached(q, categoryId, section, availableOnly, page, pageSize, sortBy);
  const categoriesPromise = getCategoriesCached();
  const sectionsPromise = getSectionsCached();
  const reservationsPromise = getMyReservations();

  return (
    <StudentCatalogClient
      booksPromise={booksPromise}
      categoriesPromise={categoriesPromise}
      sectionsPromise={sectionsPromise}
      reservationsPromise={reservationsPromise}
      initialFilters={{
        q,
        categoryId,
        section,
        availableOnly,
        page,
        sortBy
      }}
    />
  );
}
