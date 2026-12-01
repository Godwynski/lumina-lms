import { logAuditActivity } from "@/lib/audit";
import { clientIp, createRateLimiter } from "@/lib/rate-limit";

// Anyone can open the sign-in links, so failed attempts are capped to keep them from flooding the log.
export const failedSignInLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });

export function auditSignIn(userId: string, method: string) {
  return logAuditActivity(userId, "profile", userId, "login", "Signed in", { method });
}

export async function auditFailedSignIn(request: Request, method: string, error: string) {
  const ip = clientIp(request);
  if (!failedSignInLimiter.check(ip).allowed) return;
  await logAuditActivity(null, "system", null, "login_failed", `Failed sign-in: ${error.slice(0, 200)}`, { method, ip });
}
