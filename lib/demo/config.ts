import { DEMO_ACCOUNTS, type DemoAccount } from './accounts.ts';

export function isDemoModeEnabled(): boolean {
  // Shown on every deployment that has a server-side demo password. No env flag or access code.
  return (process.env.DEMO_PASSWORD?.length ?? 0) >= 12;
}

export function isLocalDemoEnabled(): boolean {
  // Next sets this to the actual dev server origin after binding its socket.
  return process.env.NODE_ENV === 'development' && process.env.LUMINA_LOCAL_DEMO === '1'
    && process.env.__NEXT_PRIVATE_ORIGIN === 'http://127.0.0.1:3000';
}

export function getDemoLoginUrl() {
  const configured = process.env.DEMO_SITE_ORIGIN;
  if (!configured) return undefined;

  try {
    const site = new URL(configured);
    if (site.protocol === 'https:' && site.origin === configured.replace(/\/$/, '')) {
      return new URL('/api/demo-login', site).href;
    }
  } catch {
    return undefined;
  }
}

export function findDemoAccount(email: string): DemoAccount | undefined {
  const normalized = email.trim().toLowerCase();
  return DEMO_ACCOUNTS.find((account) => account.email === normalized);
}
