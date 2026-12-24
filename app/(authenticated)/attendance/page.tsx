import { redirect } from "next/navigation";
import { getAttendanceHistoryPage, getMyAttendance } from "@/lib/actions/attendance";
import { getMe } from "@/lib/auth-helpers";
import { PersonalAttendance } from "./PersonalAttendance";
import { StaffAttendance } from "./StaffAttendance";

export const metadata = {
  title: "Attendance Logs",
  description: "View and manage library attendance sessions.",
};

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const me = await getMe();
  if (!me) redirect("/");

  // Managers always see everyone's records; library staff who handle attendance see them with ?view=logs.
  const showsEveryone = me.hasPermission('manage_attendance') && (me.role !== 'library_staff' || (await searchParams).view === 'logs');

  return showsEveryone
    ? <StaffAttendance initialHistory={await getAttendanceHistoryPage({ page: 1 })} />
    : <PersonalAttendance records={await getMyAttendance()} />;
}
