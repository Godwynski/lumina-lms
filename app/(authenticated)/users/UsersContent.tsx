"use client";

import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { ToolbarSearchField } from "@/components/common/ToolbarSearchField";
import { Button } from "@/components/ui/button";
import { CompactPagination } from "@/components/ui/compact-pagination";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import Link from "next/link";
import { AdminTableShell } from "@/components/admin/AdminTableShell";
import { LuminaTable, type LuminaColumn } from "@/components/common/LuminaTable";
import { TableSortSelect } from "@/components/common/TableSort";
import { StatusBadge } from "@/components/common/StatusBadge";
import { RoleBadge, ROLE_LABELS } from "@/components/common/RoleBadge";
import { bustAvatarCache } from "@/lib/utils/avatar-cache";
import { EmailText } from "@/components/common/EmailText";
import tableStyles from "@/components/users/user-tables.module.css";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/lib/auth-helpers";
import type { User } from "@/lib/types";
import { getUsers, type UserDirectorySort } from "@/lib/actions/users";
import { useSearchText } from "@/hooks/use-search-text";
import { errorText } from "@/lib/action-error";
import { useServerList } from "@/hooks/use-server-list";

const sortOptions: { value: UserDirectorySort; label: string }[] = [
  { value: "recent", label: "Newest users" },
  { value: "name-asc", label: "Name (A–Z)" },
  { value: "name-desc", label: "Name (Z–A)" },
  { value: "id-asc", label: "ID (ascending)" },
  { value: "id-desc", label: "ID (descending)" },
  { value: "program-asc", label: "Program (A–Z)" },
  { value: "program-desc", label: "Program (Z–A)" },
];

interface UsersContentProps {
  users: User[];
  count: number;
  currentRole: UserRole;
  initialTab?: "all" | "review";
}

const PAGE_SIZE = 12;
const LIVE_TABLES = ["profiles"];

const TAB_LABELS = {
  all: "All",
  review: "Pending Review",
  super_admin: ROLE_LABELS.super_admin,
  librarian: ROLE_LABELS.librarian,
  library_staff: ROLE_LABELS.library_staff,
  patron: ROLE_LABELS.patron,
  archived: "Archived",
};
type Tab = keyof typeof TAB_LABELS;

const firstRequest = (tab: Tab) => ({ tab, search: "", page: 1, sort: "recent" as UserDirectorySort });
const loadUsers = ({ sort, ...request }: ReturnType<typeof firstRequest>) =>
  getUsers({ ...request, pageSize: PAGE_SIZE, ...(sort !== "recent" && { sort }) });

export function UsersContent({ users: initialUsers, count, currentRole, initialTab = "all" }: UsersContentProps) {
  const { request: { tab: activeTab, sort, search: appliedSearch, page }, update, data: { users, total }, error, isLoading } = useServerList({
    firstRequest: firstRequest(initialTab), firstData: { users: initialUsers, total: count }, load: loadUsers, tables: LIVE_TABLES,
  });
  const search = useSearchText(appliedSearch, (text) => update({ search: text }));
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);

  // Librarians don't manage Super Admins; only managers see archived accounts.
  const visibleTabs = (Object.keys(TAB_LABELS) as Tab[]).filter((tab) =>
    tab === "super_admin" ? currentRole !== "librarian"
      : tab !== "archived" || currentRole === "super_admin" || currentRole === "librarian");

  const changeSort = (sort: UserDirectorySort) => update({ sort, search: search.flush() });
  const columnSort = (field: "name" | "id" | "program") => {
    const direction = sort === `${field}-asc` ? "asc" : sort === `${field}-desc` ? "desc" : undefined;
    return { direction, onToggle: () => changeSort(`${field}-${direction === "asc" ? "desc" : "asc"}`) } as const;
  };
  const columns: LuminaColumn<User>[] = [
    {
      header: "User",
      sort: columnSort("name"),
      // Takes what the other columns leave, so long names wrap instead of widening the table.
      className: "w-full max-w-0",
      cell: (user) => (
        <div className="flex items-center gap-3">
          <Avatar className="h-8 w-8">
            <AvatarImage src={bustAvatarCache(user.avatarUrl, user.updatedAt)} alt={user.name} className="object-cover" />
            <AvatarFallback>{user.name.charAt(0)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 break-words">
            <Link href={`/users/${user.id}`} className="block font-medium text-foreground underline-offset-2 hover:underline after:absolute after:inset-0">{user.name}</Link>
            <p className="break-words text-xs text-muted-foreground"><EmailText email={user.email} /></p>
          </div>
        </div>
      )
    },
    {
      header: "ID",
      sort: columnSort("id"),
      className: "whitespace-nowrap",
      cell: (user) => <span className="font-mono text-xs font-medium whitespace-nowrap">{user.student_id || "No ID"}</span>
    },
    {
      header: "Role",
      className: "whitespace-nowrap",
      cell: (user) => <RoleBadge role={user.role} />
    },
    {
      header: "Status",
      cell: (user) => <StatusBadge status={user.status} />
    },
    {
      header: "Academic Program",
      sort: columnSort("program"),
      className: "text-xs text-muted-foreground",
      cell: (user) => (
        <span className="text-xs text-muted-foreground">{user.department || "No Program"}</span>
      )
    }
  ];

  return (
    <>
      <AdminTableShell
        className={cn("min-h-[calc(100svh-120px)]", tableStyles.area)}
        feedback={
          error ? <div role="alert" className="status-danger rounded-lg px-3 py-2 text-sm">{errorText(error, "Failed to load users")}</div> : null
        }
        controls={(
          <div className="app-toolbar-row w-full">
            <div className="app-toolbar-search max-sm:basis-full">
              <ToolbarSearchField
                label="Search users by name or email"
                placeholder="Search by name or email"
                value={search.text}
                onChange={search.type}
                onClear={() => update({ search: search.clear() })}
              />
            </div>
            <Sheet open={isFilterModalOpen} onOpenChange={setIsFilterModalOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="outline"
                  className="app-toolbar-control max-w-full shrink-0 gap-2 px-3.5 max-sm:grow"
                >
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  <span>Filters</span>
                  {activeTab !== "all" && (
                    <span className="truncate rounded-md bg-primary/10 px-1.5 py-0.5 text-xs text-primary">{TAB_LABELS[activeTab]}</span>
                  )}
                </Button>
              </SheetTrigger>
              <SheetContent side="right" responsiveBottom className="sm:max-w-[400px] p-0 overflow-hidden flex flex-col [@media(max-height:20rem)]:overflow-y-auto">
                <SheetHeader className="p-5 pb-3 border-b border-border/10">
                  <SheetTitle>Filter Users</SheetTitle>
                  <SheetDescription>
                    Filter the user directory by role, pending review, or archive status.
                  </SheetDescription>
                </SheetHeader>
                <div className="grid gap-2 p-5 overflow-y-auto [@media(max-height:20rem)]:shrink-0 [@media(max-height:20rem)]:overflow-visible">
                  {visibleTabs.map((tab) => (
                    <Button
                      key={tab}
                      onClick={() => {
                        update({ tab, search: search.flush() });
                        setIsFilterModalOpen(false);
                      }}
                      variant={activeTab === tab ? "default" : "outline"}
                      aria-pressed={activeTab === tab}
                      className="justify-start px-4 text-sm rounded-xl"
                    >
                      {TAB_LABELS[tab]}
                    </Button>
                  ))}
                </div>
              </SheetContent>
            </Sheet>
            <TableSortSelect
              className={cn(tableStyles.sort, "max-sm:grow")}
              options={sortOptions}
              value={sort}
              onChange={(value) => changeSort(value as UserDirectorySort)}
            />
          </div>
        )}
        pagination={
          total > 0 && (
            <CompactPagination
              page={page}
              totalItems={total}
              pageSize={PAGE_SIZE}
              onPageChange={(next) => update({ page: next })}
              itemLabel="users"
            />
          )
        }
      >
        <div aria-busy={isLoading || undefined}>
          <LuminaTable
            data={users}
            columns={columns}
            isLoading={isLoading && users.length === 0}
            rowClassName="relative"
            noBorder
            layoutClasses={{ compact: tableStyles.compact, table: tableStyles.table }}
            renderMobileRow={(user) => (
              <div className="flex items-start gap-3">
                <Avatar className="h-10 w-10 shrink-0">
                  <AvatarImage src={bustAvatarCache(user.avatarUrl, user.updatedAt)} alt={user.name} className="object-cover" />
                  <AvatarFallback>{user.name.charAt(0)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <Link href={`/users/${user.id}`} className="min-w-0 break-words font-medium text-foreground text-sm underline-offset-2 hover:underline after:absolute after:inset-0">{user.name}</Link>
                    <StatusBadge status={user.status} />
                  </div>
                  <p className="break-words text-xs text-muted-foreground"><EmailText email={user.email} /></p>
                  <div className="mt-2 flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <RoleBadge role={user.role} />
                    <span className="min-w-0 break-words font-mono">{user.student_id || "No ID"}</span>
                    <span className="min-w-0 break-words">{user.department}</span>
                  </div>
                </div>
              </div>
            )}
          />
        </div>
      </AdminTableShell>
    </>
  );
}

