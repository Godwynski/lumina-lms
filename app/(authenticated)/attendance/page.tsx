import { Suspense } from "react";
import AttendanceSkeleton from './loading';
import { getMe } from "@/lib/auth-helpers";
import { redirect } from "next/navigation";
import { AttendanceClient } from "./AttendanceClient";
import { getAttendanceHistory, getAttendanceHistoryPage } from "@/lib/actions/attendance";

export const metadata = {
  title: "Attendance Logs",
  description: "View and manage library attendance sessions.",
};

interface PageProps {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function AttendancePage({ searchParams }: PageProps) {
  const me = await getMe();
  if (!me) redirect("/");

  // Resolve searchParams since they are dynamic in Next.js 15
  const resolvedParams = await searchParams;
  const viewParam = typeof resolvedParams.view === 'string' ? resolvedParams.view : '';

  const hasAttendancePerm = me.hasPermission('manage_attendance') && !me.isDeactivatedSA;
  const isStaff = me.role === 'super_admin' || me.role === 'librarian';
  const showSystemLogs = hasAttendancePerm && (viewParam === 'logs' || isStaff);

  const systemTodayPromise = showSystemLogs ? getAttendanceHistory(undefined, { range: 'today' }) : undefined;
  const systemHistoryPromise = showSystemLogs ? getAttendanceHistoryPage({ page: 1 }) : undefined;
  const personalHistoryPromise = getAttendanceHistory(me.user.id);

  return (
    <Suspense fallback={<AttendanceSkeleton />}>
      <AttendanceClient 
        systemTodayPromise={systemTodayPromise}
        systemHistoryPromise={systemHistoryPromise}
        personalHistoryPromise={personalHistoryPromise}
        isStaff={showSystemLogs}
        userId={me.user.id}
      />
    </Suspense>
  );
}
