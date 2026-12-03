import { Suspense } from "react";
import AuditSkeleton from './loading';
import { getUserRole } from "@/lib/auth-helpers";
import { redirect } from "next/navigation";
import { AuditLogClient } from "@/components/admin/AuditLogClient";

export const metadata = {
  title: "Audit Logs",
};

// Synchronous page shell — responds immediately.
export default function AuditPage() {
  return (
    <Suspense fallback={<AuditSkeleton />}>
      <AuditAuthGate />
    </Suspense>
  );
}

// Only awaits getUserRole() — a cache()-memoized call that reuses the
// auth already fetched by the layout. No extra round-trip.
async function AuditAuthGate() {
  const role = await getUserRole();

  if (role !== "super_admin" && role !== "librarian") {
    redirect("/dashboard?error=unauthorized");
  }

  return (
    <AuditLogClient />
  );
}
