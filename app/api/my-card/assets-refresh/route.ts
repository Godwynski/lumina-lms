import { withAuthApi, apiSuccess } from "@/lib/api-utils";
import { logAuditActivity } from "@/lib/audit";
import { ensureStaticLibraryCardAssets } from "@/lib/library-card-assets.server";

export const POST = withAuthApi(async (request, { user }) => {
  const assets = await ensureStaticLibraryCardAssets({
    userId: user.id,
    fallbackEmail: user.email,
    fallbackAvatarUrl:
      (user.user_metadata?.avatar_url as string | undefined) || null,
    forceQrRegeneration: true,
  });

  await logAuditActivity(user.id, "library_card", null, "regenerate_card_qr", "Regenerated a library card QR code", { student_user_id: user.id });

  return apiSuccess({
    student_id: assets.studentId,
    qr_url: assets.qrUrl,
    profile_url: assets.profileUrl,
  });
});
