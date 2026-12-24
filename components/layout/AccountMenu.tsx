"use client";

import { useRef, useState, type ComponentProps, type ReactElement } from "react";
import Link from "next/link";
import { Loader2, LogOut, Settings } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { useLogout } from "@/hooks/use-logout";
import { bustAvatarCache } from "@/lib/utils/avatar-cache";

export interface AccountUser {
  email?: string;
  user_metadata?: { full_name?: string; avatar_url?: string };
}

/** How the signed-in person is shown. The live profile wins over the one the page was loaded with. */
export function useAccount(
  user?: AccountUser | null,
  loadedProfile?: { full_name?: string | null; avatar_url?: string | null } | null
) {
  const { profile: liveProfile } = usePreferences();
  const profile = liveProfile || loadedProfile;
  const name = profile?.full_name || user?.user_metadata?.full_name || user?.email?.split("@")[0] || "User";

  return {
    name,
    email: user?.email ?? "",
    avatarUrl: bustAvatarCache(profile?.avatar_url || user?.user_metadata?.avatar_url, liveProfile?.updated_at),
    initials: name.split(" ").map((word) => word[0]).join("").toUpperCase().slice(0, 2),
  };
}

/** The account menu (profile and log out) and its log-out confirmation. `children` is the button that opens it. */
export function AccountMenu({
  account,
  role,
  container,
  onNavigate,
  children,
  ...menu
}: {
  account: ReturnType<typeof useAccount>;
  role?: string | null;
  /** Keeps the menu and the dialog inside the phone drawer, which traps focus. */
  container?: HTMLElement | null;
  onNavigate?: () => void;
  children: ReactElement;
} & Pick<ComponentProps<typeof DropdownMenuContent>, "className" | "side" | "align">) {
  const { logout, isLoggingOut } = useLogout();
  const [confirming, setConfirming] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild ref={trigger}>{children}</DropdownMenuTrigger>
        <DropdownMenuContent
          portalContainer={container}
          onCloseAutoFocus={(event) => {
            if (confirming) event.preventDefault();
          }}
          {...menu}
        >
          <DropdownMenuLabel className="flex items-center gap-2 px-2 py-1.5 font-normal">
            <Avatar className="rounded-lg">
              <AvatarImage src={account.avatarUrl} alt="" />
              <AvatarFallback className="rounded-lg bg-sidebar-accent font-bold text-sidebar-accent-foreground">
                {account.initials}
              </AvatarFallback>
            </Avatar>
            <div className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate font-semibold">{account.name}</span>
              <span className="truncate text-xs text-muted-foreground">{account.email}</span>
            </div>
            {role && (
              <span className="rounded-lg bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                {role.replaceAll("_", " ")}
              </span>
            )}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem asChild>
              <Link href="/profile" className="flex w-full cursor-pointer items-center" onClick={onNavigate}>
                <Settings className="mr-2 h-4 w-4" />
                <span>My Profile</span>
              </Link>
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="cursor-pointer font-semibold text-red-600 focus:text-red-600"
            onSelect={() => setConfirming(true)}
          >
            <LogOut className="mr-2 h-4 w-4" />
            <span>Log out</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog
        open={confirming}
        onOpenChange={(open) => {
          if (!isLoggingOut) setConfirming(open);
        }}
      >
        <DialogContent
          portalContainer={container}
          showCloseButton={!isLoggingOut}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            trigger.current?.focus();
          }}
          className="max-w-sm rounded-xl p-5"
        >
          {isLoggingOut ? (
            <DialogHeader className="items-center py-4 text-center">
              <Loader2 aria-hidden="true" className="mb-2 size-8 text-primary motion-safe:animate-spin" />
              <DialogTitle>Logging out...</DialogTitle>
              <DialogDescription>Ending your current session.</DialogDescription>
            </DialogHeader>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle className="text-base">Log out?</DialogTitle>
                <DialogDescription>You will be signed out of your current session.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" className="h-9 rounded-lg" onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
                <Button variant="destructive" className="h-9 rounded-lg" onClick={logout}>
                  Log out
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
