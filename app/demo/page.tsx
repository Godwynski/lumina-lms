import type { Metadata } from 'next';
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
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-6 px-5 py-12">
      <h1 className="text-2xl font-extrabold tracking-tight">Quick Demo Access</h1>
      {localDemo || demoLoginUrl || isDemoModeEnabled() ? (
        <DemoAccess demoLoginUrl={demoLoginUrl} />
      ) : (
        <p className="text-muted-foreground">Demo sign-in is unavailable.</p>
      )}
    </main>
  );
}
