"use client";

import { AccountMenu, useAccount, type AccountUser } from "@/components/layout/AccountMenu";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";

/** The account button on the landing page. */
export function UserNav({ user, profile, role }: {
  user: AccountUser;
  profile: { full_name?: string | null; avatar_url?: string | null } | null;
  role: string | null;
}) {
  const { role: liveRole } = usePreferences();
  const account = useAccount(user, profile);

  return (
    <AccountMenu account={account} role={liveRole || role} className="w-64" align="end">
      <Button
        variant="ghost"
        className="relative h-11 w-11 rounded-xl transition-all hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-slate-300 data-[state=open]:bg-slate-100 md:h-10 md:w-10"
        aria-label={`${account.initials} — account menu for ${account.name}`}
      >
        <Avatar className="h-10 w-10 rounded-xl border border-slate-300">
          <AvatarImage src={account.avatarUrl} alt={account.name} />
          <AvatarFallback className="bg-slate-100 font-bold text-slate-700">{account.initials}</AvatarFallback>
        </Avatar>
      </Button>
    </AccountMenu>
  );
}
