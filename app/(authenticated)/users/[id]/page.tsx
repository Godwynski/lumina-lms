import { Suspense } from "react";
import { getMe } from "@/lib/auth-helpers";
import { redirect, notFound } from "next/navigation";
import { UserDetailClient } from "./UserDetailClient";
import { isUuid } from "@/lib/identifiers";
import { mapProfileToUser } from "@/lib/utils/mappers";
import { getBorrowingHistory } from "@/lib/actions/history";

export const metadata = { title: "User Profile" };

export default function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="space-y-6">
      <Suspense fallback={<div className="p-8"><div className="h-64 w-full animate-pulse bg-muted rounded-xl" /></div>}>
        <UserDetailLoader params={params} />
      </Suspense>
    </div>
  );
}

async function UserDetailLoader({ params }: { params: Promise<{ id: string }> }) {
  const [me, { id }] = await Promise.all([getMe(), params]);
  if (!me) redirect("/");
  if (me.role !== "super_admin" && me.role !== "librarian") redirect("/dashboard");
  if (!isUuid(id)) notFound();

  const [{ data, error }, history] = await Promise.all([
    me.supabase.from("profiles").select("*, library_cards(*)").eq("id", id).single(),
    getBorrowingHistory(id, 1, 10, "all", undefined, me.supabase),
  ]);
  if (error || !data) notFound();
  // Same rule as the directory: librarians never see super admin accounts.
  if (me.role !== "super_admin" && data.role === "super_admin") notFound();

  return <UserDetailClient initialUser={mapProfileToUser(data as Record<string, unknown>)} currentRole={me.role} initialHistory={history} />;
}
