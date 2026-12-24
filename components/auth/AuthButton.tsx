import { getMe } from "@/lib/auth-helpers";
import { UserNav } from "@/components/layout/UserNav";

/** The signed-in user's menu; nothing for visitors. */
export async function AuthButton() {
  const me = await getMe();
  return me && <UserNav user={me.user} profile={me.profile} role={me.role} />;
}
