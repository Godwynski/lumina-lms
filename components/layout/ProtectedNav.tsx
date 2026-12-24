"use client";

import { useState, type ComponentType } from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  BarChart3,
  BookMarked,
  BookOpen,
  ChevronsUpDown,
  History,
  LayoutDashboard,
  Loader2,
  RefreshCw,
  ScrollText,
  Settings,
  UserCheck,
  Users,
} from "lucide-react";
import { AccountMenu, useAccount, type AccountUser } from "@/components/layout/AccountMenu";
import { Logo } from "@/components/layout/Logo";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { hasPermission, type AccessRule, type Profile, type Role } from "@/lib/auth/permissions";

type NavItem = AccessRule & {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** This page also has a log of everyone, at "?view=logs", for staff with this permission. */
  log?: { label: string; permissionKey: AccessRule["permissionKey"] };
};

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Daily",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, minRole: "patron" },
      { href: "/student-catalog", label: "Catalog", icon: BookOpen, minRole: "patron" },
      { href: "/circulation", label: "Circulation Desk", icon: RefreshCw, minRole: "library_staff", permissionKey: "manage_circulation" },
    ],
  },
  {
    label: "Records",
    items: [
      { href: "/history", label: "My Borrowing", icon: History, minRole: "patron", log: { label: "Borrowing Logs", permissionKey: "manage_circulation" } },
      { href: "/attendance", label: "My Attendance", icon: UserCheck, minRole: "patron", log: { label: "Attendance Logs", permissionKey: "manage_attendance" } },
    ],
  },
  {
    label: "Manage",
    items: [
      { href: "/inventory", label: "Inventory", icon: BookMarked, minRole: "library_staff", permissionKey: "manage_inventory" },
      { href: "/users", label: "User Directory", icon: Users, minRole: "librarian", permissionKey: "view_admin_dashboard" },
    ],
  },
  {
    label: "Admin",
    items: [
      { href: "/analytics", label: "Analytics", icon: BarChart3, minRole: "librarian", permissionKey: "view_admin_dashboard" },
      { href: "/policies", label: "System Configuration", icon: Settings, minRole: "librarian", permissionKey: "view_admin_dashboard" },
      { href: "/audit", label: "Audit Logs", icon: ScrollText, minRole: "librarian", permissionKey: "view_admin_dashboard" },
    ],
  },
];

/** Managers get only the log, a permitted Student Assistant gets the log and their own page, and everyone else only their own. */
function navLinks({ href, label, log }: NavItem, role: Role, profile: Profile | null) {
  const own = { href, label, view: null };
  if (!log || !hasPermission(role, { minRole: "library_staff", permissionKey: log.permissionKey }, profile)) return [own];
  const logs = { href: `${href}?view=logs`, label: log.label, view: "logs" };
  return role === "library_staff" ? [own, logs] : [logs];
}

function NavLinkStatus() {
  const { pending } = useLinkStatus();

  return (
    <span
      role="status"
      className="absolute right-2 top-1/2 size-4 -translate-y-1/2 group-data-[collapsible=icon]:bottom-0 group-data-[collapsible=icon]:right-0 group-data-[collapsible=icon]:top-auto group-data-[collapsible=icon]:size-3 group-data-[collapsible=icon]:translate-y-0"
    >
      {pending && (
        <>
          <Loader2 aria-hidden="true" className="size-full motion-safe:animate-spin" />
          <span className="sr-only">Loading page</span>
        </>
      )}
    </span>
  );
}

export function ProtectedNav({ user }: { user?: AccountUser | null }) {
  const { isMobile, setOpenMobile } = useSidebar();
  const pathname = usePathname();
  const view = useSearchParams().get("view");
  const { role, profile } = usePreferences();
  const account = useAccount(user);
  const [drawerFooter, setDrawerFooter] = useState<HTMLDivElement | null>(null);

  const groups = NAV_GROUPS.map(({ label, items }) => ({
    label,
    links: items
      .filter((item) => hasPermission(role, item, profile))
      .flatMap((item) => {
        const links = navLinks(item, role, profile);
        const onPage = pathname === item.href;
        const isHere = onPage || pathname.startsWith(`${item.href}/`);
        return links.map((link) => ({
          ...link,
          icon: item.icon,
          current: isHere && (links.length === 1 || (view === "logs") === (link.view === "logs"))
            ? onPage ? "page" as const : "location" as const
            : undefined,
        }));
      }),
  })).filter((group) => group.links.length > 0);

  return (
    <Sidebar>
      <SidebarHeader className="flex h-16 shrink-0 flex-row items-center gap-4 px-4 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
        <SidebarTrigger className="hidden h-8 w-8 shrink-0 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground touch:h-11 touch:w-11 lg:flex" />
        <Link
          href="/dashboard"
          className="flex shrink-0 items-center gap-3 group-data-[collapsible=icon]:hidden touch:min-h-11"
          onClick={() => setOpenMobile(false)}
        >
          <Logo size={20} className="shrink-0 scale-90" />
          <div className="flex flex-col whitespace-nowrap">
            <span className="text-base font-bold leading-none tracking-tight text-sidebar-foreground">Lumina</span>
            <span className="mt-1 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">LMS Platform</span>
          </div>
        </Link>
      </SidebarHeader>

      <SidebarContent className="px-2 group-data-[collapsible=icon]:px-0">
        <nav className="flex h-full flex-col gap-1" aria-label="Main Navigation">
          {groups.map((group) => (
            <SidebarGroup key={group.label} className="py-1.5">
              <SidebarGroupLabel className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                {group.label}
              </SidebarGroupLabel>
              <SidebarMenu>
                {group.links.map((link) => (
                  <SidebarMenuItem key={link.href}>
                    <SidebarMenuButton asChild isActive={!!link.current} tooltip={link.label}>
                      <Link href={link.href} aria-label={link.label} aria-current={link.current} className="relative">
                        <link.icon />
                        <span className="truncate group-data-[collapsible=icon]:hidden">{link.label}</span>
                        <NavLinkStatus />
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          ))}
        </nav>
      </SidebarContent>

      <SidebarFooter ref={isMobile ? setDrawerFooter : undefined} className="mt-auto border-t border-sidebar-border">
        <AccountMenu
          account={account}
          container={isMobile ? drawerFooter : undefined}
          onNavigate={() => setOpenMobile(false)}
          className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg"
          side="bottom"
          align="end"
        >
          <SidebarMenuButton
            size="lg"
            closeOnMobile={false}
            className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground group-data-[collapsible=icon]:p-0"
          >
            <Avatar aria-hidden="true" className="rounded-lg">
              <AvatarImage src={account.avatarUrl} alt="" fetchPriority="high" />
              <AvatarFallback className="rounded-lg bg-sidebar-accent font-bold text-sidebar-accent-foreground">
                {account.initials}
              </AvatarFallback>
            </Avatar>
            <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
              <span className="truncate font-semibold">{account.name}</span>
              <span className="truncate text-xs text-muted-foreground">{account.email}</span>
            </div>
            <span className="sr-only">Account menu for {account.name}</span>
            <ChevronsUpDown className="ml-auto group-data-[collapsible=icon]:hidden" />
          </SidebarMenuButton>
        </AccountMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
