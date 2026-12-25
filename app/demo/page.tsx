import type { Metadata } from 'next';
import Link from 'next/link';
import { DemoAccess } from '@/components/demo-access';
import { getDemoLoginUrl, isDemoModeEnabled, isLocalDemoEnabled } from '@/lib/demo/config';

export const metadata: Metadata = {
  title: 'Quick Demo Access',
  robots: { index: false },
};

export const dynamic = 'force-dynamic';

export default function DemoPage() {
  const localDemo = isLocalDemoEnabled();
  const demoLoginUrl = localDemo ? undefined : getDemoLoginUrl();

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col justify-center gap-6 px-5 py-12">
      <h1 className="text-2xl font-extrabold tracking-tight">Quick Demo Access</h1>
      {localDemo || demoLoginUrl || isDemoModeEnabled() ? (
        <DemoAccess demoLoginUrl={demoLoginUrl} />
      ) : (
        <p className="text-muted-foreground">Demo sign-in is unavailable.</p>
      )}
      <Link href="/" className="inline-flex min-h-11 items-center self-start text-sm font-semibold underline underline-offset-4">Back to Home</Link>
    </main>
  );
}
