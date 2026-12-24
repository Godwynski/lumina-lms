'use server'

import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { createSafeAction } from "./action-utils";
import { OnboardingSchema } from "@/lib/validations/api";
import { isValidProgramList, parseProgramList } from "@/lib/actions/policy-constants";

const FALLBACK_PROGRAMS = ["Information Technology", "Computer Science", "Business Administration", "Engineering"];

export async function getAcademicPrograms() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('system_settings')
    .select('value')
    .eq('key', 'academic_programs')
    .single();

  if (error || !data) {
    return FALLBACK_PROGRAMS;
  }

  const names = parseProgramList(data.value);
  return names.length > 0 ? names : FALLBACK_PROGRAMS;
}

/** The saved program list, or null when there is none to check against. */
async function savedProgramList(supabase: SupabaseClient): Promise<string[] | null> {
  const { data, error } = await supabase.from('system_settings').select('value').eq('key', 'academic_programs').maybeSingle();
  if (error || typeof data?.value !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(data.value);
    return isValidProgramList(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Completes the profile form. A PENDING account fills it in before a librarian approves it. */
export const submitOnboarding = createSafeAction(
  OnboardingSchema,
  async ({ address, phone, patron_type, department }, { userId, supabase, profile }) => {
    if (profile.onboarding_completed && profile.status !== 'PENDING') throw new Error('Onboarding already completed');

    const resolvedDepartment = department?.trim() || null;

    // A student picks a program from the library's list. The form also offers the program
    // already saved on the profile, so that one is accepted too.
    if (patron_type === "student" && resolvedDepartment && resolvedDepartment !== profile.department) {
      const programs = await savedProgramList(supabase);
      const chosen = resolvedDepartment.toLowerCase();
      if (programs && !programs.some((name) => name.trim().toLowerCase() === chosen)) {
        throw new Error('Choose an academic program from the list');
      }
    }

    // student_id is not set here: the sign-up trigger and card provisioning assign it,
    // and the profile guard trigger rejects users setting it themselves.
    const { data: updatedProfile, error } = await supabase
      .from('profiles')
      .update({
        address,
        phone,
        patron_type,
        department: resolvedDepartment,
        onboarding_completed: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId)
      .or('status.eq.PENDING,onboarding_completed.is.null,onboarding_completed.eq.false')
      .select('id')
      .maybeSingle();

    if (error) throw error;
    if (!updatedProfile) throw new Error('Onboarding already completed');

    revalidatePath('/');
    return null;
  },
  { allowInactive: true },
);
