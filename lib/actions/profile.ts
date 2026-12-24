'use server'

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { createSafeAction } from "./action-utils";

async function saveAvatarUrl(supabase: SupabaseClient, userId: string, avatarUrl: string | null) {
  const { error } = await supabase
    .from('profiles')
    .update({ avatar_url: avatarUrl, updated_at: new Date().toISOString() })
    .eq('id', userId);
  if (error) {
    logger.error("profile", "Saving the avatar URL failed", { error: error.message });
    throw new Error(`Failed to ${avatarUrl ? "update" : "remove"} profile picture.`);
  }
}

/** Updates the current user's profile avatar URL. */
export const updateAvatarUrl = createSafeAction(z.string(), async (url, { userId, supabase, profile }) => {
  // Only the user's own folder in this project's avatars bucket (what AvatarManager uploads to);
  // the URL is later downloaded server-side for the library card.
  const ownAvatarPrefix = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatars/${userId}/`;
  if (!url.startsWith(ownAvatarPrefix) || url.includes("..")) throw new Error("Invalid avatar URL.");

  await saveAvatarUrl(supabase, userId, url);

  try {
    const { ensureStaticLibraryCardAssets } = await import("@/lib/library-card-assets.server");
    await ensureStaticLibraryCardAssets({ userId, fallbackEmail: profile.email, fallbackAvatarUrl: url });
  } catch (error) {
    logger.error("profile", "Failed to sync library card assets", { error });
  }

  revalidatePath('/profile');
  return null;
});

/** Clears the current user's profile photo (P2-PRF-006). */
export const removeAvatar = createSafeAction(null, async (_input, { userId, supabase }) => {
  await saveAvatarUrl(supabase, userId, null);
  revalidatePath('/profile');
  return null;
});
