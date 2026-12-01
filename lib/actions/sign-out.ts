"use server";

import { getMe } from "@/lib/auth-helpers";
import { logAuditActivity } from "@/lib/audit";

/** Called just before the browser signs out, while the session still says who it is. */
export async function recordSignOut() {
  const me = await getMe();
  if (me) await logAuditActivity(me.user.id, "profile", me.user.id, "logout", "Signed out");
}
