import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST, demoLoginRateLimiter } from '@/app/api/demo-login/route';

const { signIn } = vi.hoisted(() => ({ signIn: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { signInWithPassword: signIn } }),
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
