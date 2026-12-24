import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getMe } from "@/lib/auth-helpers";
import { getBorrowingHistory } from "@/lib/actions/history";
import { parsePage } from "@/lib/utils";
import HistoryContent, { HistorySkeleton } from "./HistoryContent";

type HistorySearchParams = Promise<{ page?: string; status?: string; resolution?: string; q?: string; view?: string; sort?: string }>;

/** Managers always see everyone's records; library staff who handle circulation see them with ?view=logs. */
function showsAllLogs(me: NonNullable<Awaited<ReturnType<typeof getMe>>>, view?: string) {
  return me.hasPermission("manage_circulation") && (me.role !== "library_staff" || view === "logs");
}

export async function generateMetadata({ searchParams }: { searchParams: HistorySearchParams }) {
  const me = await getMe();
  if (!me) return { title: "My Borrowing" };

  return showsAllLogs(me, (await searchParams).view)
    ? { title: "Borrowing Logs", description: "View and manage complete library transaction registers and audit trails." }
    : { title: "My Borrowing", description: "Track your library borrowing timeline and returns." };
}

export default function HistoryPage({ searchParams }: { searchParams: HistorySearchParams }) {
  return (
    <Suspense fallback={<HistorySkeleton />}>
      <HistoryPageContent searchParams={searchParams} />
    </Suspense>
  );
}

async function HistoryPageContent({ searchParams }: { searchParams: HistorySearchParams }) {
  const { page: pageParam, status = "all", resolution = "all", q = "", view, sort = "" } = await searchParams;
  const page = parsePage(pageParam);

  const me = await getMe();
  if (!me) redirect("/");

  const userId = showsAllLogs(me, view) ? null : me.user.id;

  return (
    <HistoryContent
      historyPromise={getBorrowingHistory(userId, page, 10, status, q, undefined, resolution, sort)}
      page={page}
      statusFilter={status}
      resolutionFilter={resolution}
      searchQuery={q}
      userRole={me.role}
      userId={userId}
    />
  );
}
