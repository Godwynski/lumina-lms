import { createRateLimiter } from '@/lib/rate-limit';

// Throttle sign-in attempts per client IP so the shared demo password cannot be
// brute-forced against the published demo account emails. Exported so tests can
// reset the in-memory window between cases.
export const demoLoginRateLimiter = createRateLimiter({ limit: 5, windowMs: 60_000 });
