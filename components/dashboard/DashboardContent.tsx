import type { User } from "@supabase/supabase-js";
import { getDashboardStats, getMyCurrentBorrows } from "@/lib/actions/dashboard";
import { getMyReservations } from "@/lib/actions/reservations";
import { DEFAULT_STUDENT_FAQS } from "@/lib/actions/policy-constants";
import { getMe } from "@/lib/auth-helpers";
import { resolveStudentId } from "@/lib/library-card-assets";
import { logger } from "@/lib/logger";
import type { ProfileData, Reservation } from "@/lib/types";
import { getRoleLabel } from "@/components/common/RoleBadge";
import type { LibraryCard } from "@/components/library/DigitalCard";
import { PersonalDashboard } from "./PersonalDashboard";
import { StaffDashboard } from "./StaffDashboard";

type CardRow = { card_number: string; status: string } | null;

function toLibraryCard(user: User, profile: ProfileData, card: CardRow): LibraryCard {
  return {
    fullName: profile.full_name || getRoleLabel("patron"),
    studentId: resolveStudentId({ studentId: profile.student_id, fallbackEmail: user.email, userId: user.id, role: profile.role }) || "N/A",
    cardNumber: card?.card_number || "Pending assignment",
    department: profile.department || "General",
    status: (card?.status || profile.status || "pending").toLowerCase() as LibraryCard["status"],
    avatarUrl: profile.avatar_url,
    address: profile.address || undefined,
    phone: profile.phone || undefined,
    roleLabel: getRoleLabel(profile.role),
  };
}

function parseFaqs(value?: string | null): typeof DEFAULT_STUDENT_FAQS {
  if (!value) return DEFAULT_STUDENT_FAQS;
  try {
    return JSON.parse(value);
  } catch (error) {
    logger.error("dashboard", "Saved FAQs are not valid JSON", undefined, error);
    return DEFAULT_STUDENT_FAQS;
  }
}

export async function DashboardContent() {
  const me = await getMe();
  if (!me) return null;
  const { user, profile, role, isStaff, supabase } = me;

  const cardQuery = supabase
    .from("library_cards")
    .select("card_number, status")
    .eq("user_id", user.id)
    .maybeSingle();

  if (isStaff && (role === "super_admin" || role === "librarian")) {
    const [stats, { data: card }] = await Promise.all([getDashboardStats(), cardQuery]);
    return <StaffDashboard stats={stats} card={toLibraryCard(user, profile, card)} />;
  }

  const [{ data: card }, borrows, reservations, { data: faqs }, { data: attendanceLogs }] = await Promise.all([
    cardQuery,
    getMyCurrentBorrows(),
    getMyReservations(),
    supabase.from("system_settings").select("value").eq("key", "student_faq_list").maybeSingle(),
    supabase
      .from("attendance")
      .select("id, check_in_at, check_out_at")
      .eq("user_id", user.id)
      .order("check_in_at", { ascending: false })
      .limit(5),
  ]);

  return (
    <PersonalDashboard
      card={toLibraryCard(user, profile, card)}
      deskPermissions={isStaff ? profile.permissions : undefined}
      borrows={borrows}
      reservations={reservations as unknown as Reservation[]}
      attendanceLogs={attendanceLogs ?? []}
      faqs={parseFaqs(faqs?.value)}
    />
  );
}
