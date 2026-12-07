import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/demo-login/route';
import { demoLoginRateLimiter } from '@/app/api/demo-login/rate-limiter';
import { DEMO_ACCOUNTS } from '@/lib/demo/accounts';

const { signIn, verifyOtp, generateLink, getProfile } = vi.hoisted(() => ({
  signIn: vi.fn(), verifyOtp: vi.fn(), generateLink: vi.fn(), getProfile: vi.fn(),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { signInWithPassword: signIn, verifyOtp } }),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: getProfile, auth: { admin: { generateLink } } }),
}));

const email = 'demo.aquino@alabang.sti.edu.ph';
const password = 'server-only-demo-password-5678';
const submit = (body: unknown) => POST(new Request('http://localhost/api/demo-login', {
  method: 'POST',
  body: JSON.stringify(body),
}));

describe('Quick Demo Access', () => {
  beforeEach(() => {
    vi.stubEnv('DEMO_PASSWORD', password);
    signIn.mockReset();
    demoLoginRateLimiter.reset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('signs the approved demo account in with one click and server credentials', async () => {
    signIn.mockResolvedValue({ data: { user: { id: 'demo' } }, error: null });
    expect((await submit({ email })).status).toBe(200);
    expect(signIn).toHaveBeenCalledExactlyOnceWith({ email, password });
  });

  it('works with only DEMO_PASSWORD set: no DEMO_ONLY flag, no access code', async () => {
    vi.stubEnv('DEMO_ONLY', '');
    signIn.mockResolvedValue({ data: { user: { id: 'demo' } }, error: null });
    expect((await submit({ email })).status).toBe(200);
    expect(signIn).toHaveBeenCalledExactlyOnceWith({ email, password });
  });

  it.each(['', 'short-pass'])('stays disabled without a strong server password (%j)', async (value) => {
    vi.stubEnv('DEMO_PASSWORD', value);
    expect((await submit({ email })).status).toBe(404);
    expect(signIn).not.toHaveBeenCalled();
  });

  it('returns 401 when the demo account rejects the password', async () => {
    signIn.mockResolvedValue({ data: { user: null }, error: { message: 'Invalid login credentials' } });
    expect((await submit({ email })).status).toBe(401);
  });

  it('rejects malformed requests and accounts outside the demo list', async () => {
    expect((await submit(null)).status).toBe(400);
    expect((await submit({ email: 'other@alabang.sti.edu.ph' })).status).toBe(400);
    expect(signIn).not.toHaveBeenCalled();
  });

  it('accepts a browser form from the configured institutional landing page', async () => {
    vi.stubEnv('DEMO_LANDING_ORIGIN', 'https://library.example.com');
    signIn.mockResolvedValue({ data: { user: { id: 'demo' } }, error: null });
    const response = await POST(new Request('https://demo.example.com/api/demo-login', {
      method: 'POST',
      headers: { origin: 'https://library.example.com' },
      body: new URLSearchParams({ email }),
    }));
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('https://demo.example.com/dashboard');
    expect(signIn).toHaveBeenCalledExactlyOnceWith({ email, password });
  });

  it('rejects cross-site browser forms from an unrelated site', async () => {
    vi.stubEnv('DEMO_LANDING_ORIGIN', 'https://library.example.com');
    const response = await POST(new Request('https://demo.example.com/api/demo-login', {
      method: 'POST',
      headers: { origin: 'https://unrelated.example.com' },
      body: new URLSearchParams({ email }),
    }));
    expect(response.status).toBe(403);
    expect(signIn).not.toHaveBeenCalled();
  });

  it('throttles repeated attempts', async () => {
    for (let i = 0; i < 5; i += 1) {
      expect((await submit({})).status).toBe(400);
    }
    expect((await submit({ email })).status).toBe(429);
    expect(signIn).not.toHaveBeenCalled();
  });
});

describe('Local demo role access', () => {
  const origin = 'http://localhost:3000';
  const submitLocal = (body: unknown, entryOrigin = origin, host = origin) => POST(new Request(host + '/api/demo-login', {
    method: 'POST', headers: { origin: entryOrigin }, body: JSON.stringify(body),
  }));

  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('LUMINA_LOCAL_DEMO', '1');
    vi.stubEnv('__NEXT_PRIVATE_ORIGIN', 'http://127.0.0.1:3000');
    vi.stubEnv('DEMO_PASSWORD', '');
    signIn.mockReset();
    verifyOtp.mockReset();
    generateLink.mockReset();
    getProfile.mockReset();
    demoLoginRateLimiter.reset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(DEMO_ACCOUNTS)('starts a normal session for $label', async ({ email: demoEmail, role }) => {
    const maybeSingle = vi.fn().mockResolvedValue({ data: { id: 'fixture-id', role, status: 'ACTIVE' } });
    const eq = vi.fn().mockReturnValue({ maybeSingle });
    getProfile.mockReturnValue({ select: vi.fn().mockReturnValue({ eq }) });
    generateLink.mockResolvedValue({
      data: { user: { id: 'fixture-id' }, properties: { hashed_token: 'one-time-token' } }, error: null,
    });
    verifyOtp.mockResolvedValue({ data: { user: { id: 'fixture-id' } }, error: null });

    const response = await submitLocal({ email: demoEmail });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(eq).toHaveBeenCalledExactlyOnceWith('email', demoEmail);
    expect(generateLink).toHaveBeenCalledExactlyOnceWith({ type: 'magiclink', email: demoEmail });
    expect(verifyOtp).toHaveBeenCalledExactlyOnceWith({ token_hash: 'one-time-token', type: 'magiclink' });
    expect(signIn).not.toHaveBeenCalled();
  });

  it('denies deployment mode, a non-loopback listener, a cross-origin request, and a non-demo account', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect((await submitLocal({ email })).status).toBe(404);
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('__NEXT_PRIVATE_ORIGIN', 'http://localhost:3000');
    expect((await submitLocal({ email })).status).toBe(404);
    vi.stubEnv('__NEXT_PRIVATE_ORIGIN', 'http://127.0.0.1:3000');
    expect((await submitLocal({ email }, 'https://example.com')).status).toBe(403);
    expect((await submitLocal({ email }, 'http://192.0.2.1:3000', 'http://192.0.2.1:3000')).status).toBe(404);
    expect((await submitLocal({ email: 'real-person@example.com' })).status).toBe(400);
    expect(getProfile).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
  });

  it('rejects suspended or reassigned profiles and never verifies a mismatched auth identity', async () => {
    const maybeSingle = vi.fn()
      .mockResolvedValueOnce({ data: { id: 'fixture-id', role: 'super_admin', status: 'SUSPENDED' } })
      .mockResolvedValueOnce({ data: { id: 'fixture-id', role: 'patron', status: 'ACTIVE' } })
      .mockResolvedValueOnce({ data: { id: 'fixture-id', role: 'super_admin', status: 'ACTIVE' } });
    getProfile.mockReturnValue({ select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ maybeSingle }) }) });
    generateLink.mockResolvedValue({
      data: { user: { id: 'wrong-id' }, properties: { hashed_token: 'one-time-token' } }, error: null,
    });

    expect((await submitLocal({ email })).status).toBe(401);
    expect((await submitLocal({ email })).status).toBe(401);
    expect(generateLink).not.toHaveBeenCalled();
    expect((await submitLocal({ email })).status).toBe(401);
    expect(generateLink).toHaveBeenCalledOnce();
    expect(verifyOtp).not.toHaveBeenCalled();
  });
});
