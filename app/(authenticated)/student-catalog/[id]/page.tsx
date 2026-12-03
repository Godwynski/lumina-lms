import { Suspense } from 'react';
import BookDetailSkeleton from './loading';
import { notFound } from 'next/navigation';
import { getPublicBookById } from '@/lib/actions/public-catalog';
import { getBookAvailabilityStatus } from '@/lib/actions/reservations';
import { StudentBookDetailClient } from './StudentBookDetailClient';

export const metadata = { title: "Book Details" };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;


async function StudentBookDetailLoader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  // A malformed id can never match a book; show the not-found page instead of a database error.
  if (!UUID_PATTERN.test(id)) notFound();

  // Kick off both data fetches concurrently
  const bookPromise = getPublicBookById(id);
  const availabilityPromise = getBookAvailabilityStatus(id);

  return (
    <StudentBookDetailClient
      bookPromise={bookPromise}
      availabilityPromise={availabilityPromise}
      id={id}
    />
  );
}

export default function StudentBookDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="w-full min-w-0 max-w-4xl">
      <Suspense fallback={<BookDetailSkeleton />}>
        <StudentBookDetailLoader params={params} />
      </Suspense>
    </div>
  );
}
