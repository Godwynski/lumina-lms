import { Suspense, use } from "react";
import UsersSkeleton from './loading';
import { getMe } from "@/lib/auth-helpers";
import { redirect } from "next/navigation";
import { UsersContent } from "./UsersContent";
import { getUsers } from "@/lib/actions/users";

export const metadata = { title: "User Directory" };

const PAGE_SIZE = 12;
type DirectorySearch = Promise<{ tab?: string | string[] }>;

// getMe() is cache()-memoized — reuses the auth result from the layout,
// zero extra network round-trip. The .then() chain is non-blocking.
function buildUsersPromise(searchParams: DirectorySearch) {
  return getMe().then(async (me) => {
    if (!me) redirect("/");
    const { role } = me;

    if (role !== "super_admin" && role !== "librarian") {
      redirect("/dashboard");
    }

    const initialTab: "all" | "review" = (await searchParams).tab === "review" ? "review" : "all";
    const { users, total } = await getUsers({ tab: initialTab, page: 1, pageSize: PAGE_SIZE });

    return {
      users,
      count: total,
      currentRole: role,
      initialTab,
    };
  });
}

// Synchronous page shell — responds immediately.
// Promise fires in the background; UsersContent uses use() to consume it.
export default function UsersPage({ searchParams }: { searchParams: DirectorySearch }) {
  const usersPromise = buildUsersPromise(searchParams);

  return (
    <Suspense fallback={<UsersSkeleton />}>
      <UserPageWrapper usersPromise={usersPromise} />
    </Suspense>
  );
}

function UserPageWrapper({ usersPromise }: { usersPromise: ReturnType<typeof buildUsersPromise> }) {
  const { currentRole, initialTab } = use(usersPromise);
  return <UsersContent key={initialTab} usersPromise={usersPromise} currentRole={currentRole} initialTab={initialTab} />;
}
