import { createClient } from "@/lib/supabase/server";
import { type EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { type NextRequest } from "next/server";
import { safeNextPath } from "@/lib/utils";
import { auditFailedSignIn, auditSignIn } from "@/lib/audit-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const token_hash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = safeNextPath(searchParams.get("next"));

  if (token_hash && type) {
    const supabase = await createClient();

    const { data, error } = await supabase.auth.verifyOtp({
      type,
      token_hash,
    });
    if (!error) {
      if (data.user) await auditSignIn(data.user.id, "email link");
      // redirect user to specified redirect URL or root of app
      redirect(next);
    } else {
      await auditFailedSignIn(request, "email link", error.message);
      // redirect the user to an error page with some instructions
      redirect(`/error?error=${encodeURIComponent(error?.message || "Verification failed")}`);
    }
  }

  // redirect the user to an error page with some instructions
  redirect(`/error?error=${encodeURIComponent("No token hash or type")}`);
}
