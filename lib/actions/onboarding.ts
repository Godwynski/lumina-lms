'use server'

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { OnboardingSchema } from "@/lib/validations/api";
import { isValidProgramList } from "@/lib/actions/policy-constants";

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

  try {
    // Try JSON first. A saved list that is not a list of names falls back to the defaults.
    if (data.value.startsWith('[') && data.value.endsWith(']')) {
      const parsed: unknown = JSON.parse(data.value);
      const names = Array.isArray(parsed)
        ? parsed.filter((name): name is string => typeof name === 'string' && name.trim().length > 0).map((name) => name.trim())
        : [];
      return names.length > 0 ? names : FALLBACK_PROGRAMS;
    }
    // Fallback to comma-separated
    return data.value.split(',').map((s: string) => s.trim()).filter(Boolean);
  } catch {
    return data.value.split(',').map((s: string) => s.trim()).filter(Boolean);
  }
}

/** The saved program list, or null when there is none to check against. */
async function savedProgramList(supabase: Awaited<ReturnType<typeof createClient>>): Promise<string[] | null> {
  const { data, error } = await supabase.from('system_settings').select('value').eq('key', 'academic_programs').maybeSingle();
  if (error || typeof data?.value !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(data.value);
    return isValidProgramList(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function submitOnboarding(formData: {
  address: string;
  phone: string;
  department?: string | null;
  patron_type?: "student" | "faculty";
}) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) throw new Error("Unauthorized");

  const parsed = OnboardingSchema.safeParse(formData);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message || "Invalid onboarding input");
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles').select('onboarding_completed, status, department').eq('id', user.id).single();
  if (profileError) throw new Error(profileError.message);
  if (!profile) throw new Error('Profile not found');
  if (profile.onboarding_completed && profile.status !== 'PENDING') throw new Error('Onboarding already completed');

  const { address, phone, patron_type, department } = parsed.data;
  const resolvedDepartment = patron_type === "faculty" ? (department?.trim() || null) : department!.trim();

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
    .eq('id', user.id)
    .or('status.eq.PENDING,onboarding_completed.is.null,onboarding_completed.eq.false')
    .select('id')
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!updatedProfile) throw new Error('Onboarding already completed');

  revalidatePath('/');
  return { success: true };
}
