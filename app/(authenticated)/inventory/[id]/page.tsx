import { notFound, redirect } from 'next/navigation';
import { getMe } from '@/lib/auth-helpers';
import { getBookAdminDetails } from '@/lib/actions/catalog';
import { isUuid } from '@/lib/identifiers';
import { InventoryBookDetailClient } from './InventoryBookDetailClient';

export const metadata = { title: 'Inventory Book Details' };

export default async function InventoryBookDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await getMe();
  if (!me) redirect('/');

  if (!me.hasPermission('manage_inventory')) redirect('/dashboard');

  const { id } = await params;
  if (!isUuid(id)) notFound();

  const { book, copies, queue } = await getBookAdminDetails(id);
  if (!book) notFound();

  return (
    <div className="w-full min-w-0 max-w-5xl">
      <InventoryBookDetailClient
        key={id}
        initialBook={book}
        initialCopies={copies}
        initialQueue={queue}
        canManage={me.role === 'super_admin' || me.role === 'librarian'}
      />
    </div>
  );
}
