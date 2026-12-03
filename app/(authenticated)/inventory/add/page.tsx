import { Suspense } from 'react';
import AddBookSkeleton from './AddBookSkeleton';
import { redirect } from 'next/navigation';
import { getMe } from '@/lib/auth-helpers';
import { AddBookClient } from './AddBookClient';

export const metadata = { title: "Add Book" };

async function AddBookGate() {
  const me = await getMe();
  if (!me) {
    redirect('/');
  }

  if (me.role !== 'super_admin' && me.role !== 'librarian') {
    redirect('/dashboard');
  }

  return <AddBookClient />;
}

export default function AddBookPage() {
  return (
    <div className="w-full space-y-6">
      
      <Suspense fallback={<AddBookSkeleton />}>
        <AddBookGate />
      </Suspense>
    </div>
  );
}
