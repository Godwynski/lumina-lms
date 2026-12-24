import { Suspense } from "react";
import UsersSkeleton from './loading';
import { getMe } from "@/lib/auth-helpers";
import { redirect } from "next/navigation";
import { UsersContent } from "./UsersContent";
import { getUsers } from "@/lib/actions/users";

export const metadata = { title: "User Directory" };

type DirectorySearch = Promise<{ tab?: string | string[] }>;

export default function UsersPage({ searchParams }: { searchParams: DirectorySearch }) {
  return (
    <Suspense fallback={<UsersSkeleton />}>
      <UserDirectory searchParams={searchParams} />
    </Suspense>
  );
}

async function UserDirectory({ searchParams }: { searchParams: DirectorySearch }) {
  const me = await getMe();
  if (!me) redirect("/");
  if (me.role !== "super_admin" && me.role !== "librarian") redirect("/dashboard");

  const initialTab = (await searchParams).tab === "review" ? "review" : "all";
  const { users, total } = await getUsers({ tab: initialTab, page: 1, pageSize: 12 });
  return <UsersContent key={initialTab} users={users} count={total} currentRole={me.role} initialTab={initialTab} />;
}
