import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { findDemoAccount, isDemoModeEnabled, isLocalDemoEnabled } from '@/lib/demo/config';
import type { DemoAccount } from '@/lib/demo/accounts';
import { clientIp, createRateLimiter } from '@/lib/rate-limit';
import { auditFailedSignIn, auditSignIn } from '@/lib/audit-auth';

export const dynamic = 'force-dynamic';

// Throttle sign-in attempts per client IP so the shared demo password cannot be
// brute-forced against the published demo account emails. Exported so tests can
// reset the in-memory window between cases.
export const demoLoginRateLimiter = createRateLimiter({ limit: 5, windowMs: 60_000 });

const localOrigins = new Set(['http://127.0.0.1:3000', 'http://localhost:3000']);

async function signInLocalDemo(account: DemoAccount) {
  const admin = createAdminClient();
  const { data: profile, error: profileError } = await admin.from('profiles')
    .select('id,role,status').eq('email', account.email).maybeSingle();
  if (profileError || !profile || profile.role !== account.role || profile.status !== 'ACTIVE') return null;

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email: account.email });
  if (linkError || link.user?.id !== profile.id || !link.properties?.hashed_token) return null;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' });
  return !error && data.user?.id === profile.id ? profile.id as string : null;
}

// Signs a demo account in server-side so credentials never reach the browser.
export async function POST(request: Request) {
  const requestUrl = new URL(request.url);
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  const localOrigin = host ? `${requestUrl.protocol}//${host}` : requestUrl.origin;
  const localDemo = isLocalDemoEnabled() && localOrigins.has(localOrigin);
  if (!localDemo && !isDemoModeEnabled()) {
    return new NextResponse(null, { status: 404 });
  }

  if (localDemo && origin !== localOrigin) {
    return NextResponse.json({ error: 'Invalid sign-in origin' }, { status: 403 });
  }

  const limit = demoLoginRateLimiter.check(clientIp(request));
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many login attempts. Please try again shortly.' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil(limit.retryAfterMs / 1000)) } },
    );
  }

  const isForm = request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded');
  const requestOrigin = localDemo ? localOrigin : requestUrl.origin;
  if (!localDemo && isForm && (!origin || (origin !== requestOrigin && origin !== process.env.DEMO_LANDING_ORIGIN))) {
    return NextResponse.json({ error: 'Invalid sign-in origin' }, { status: 403 });
  }

  let email: unknown;
  try {
    if (isForm) {
      email = (await request.formData()).get('email');
    } else {
      const body = await request.json();
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
      }
      email = body.email;
    }
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }

  const account = typeof email === 'string' ? findDemoAccount(email) : undefined;
  if (!account) {
    return NextResponse.json({ error: 'Unknown demo account. Use one of the listed demo accounts.' }, { status: 400 });
  }

  let userId: string | null;
  if (localDemo) {
    try {
      userId = await signInLocalDemo(account);
    } catch {
      return NextResponse.json({ error: 'Local demo sign-in is unavailable.' }, { status: 503 });
    }
  } else {
    const password = process.env.DEMO_PASSWORD;
    if (!password) return NextResponse.json({ error: 'Demo is misconfigured' }, { status: 503 });
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email: account.email, password });
    userId = error ? null : data.user?.id ?? null;
  }
  if (!userId) {
    await auditFailedSignIn(request, 'demo', `Demo account ${account.email}`);
    return NextResponse.json(
      { error: 'Demo sign-in is unavailable.' },
      { status: 401 },
    );
  }

  await auditSignIn(userId, 'demo');
  if (isForm) return NextResponse.redirect(new URL('/dashboard', requestOrigin), 303);
  return NextResponse.json({ ok: true });
}
