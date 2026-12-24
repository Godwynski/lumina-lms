import { z } from "zod";
import { withAuthApi, apiSuccess, apiError } from "@/lib/api-utils";

const MAX_BODY_LENGTH = 1024;
const viewMode = z.enum(["cards", "table"]).optional();
const PreferencesSchema = z.object({ inventoryView: viewMode, catalogView: viewMode }).strict();

/** Saves the signed-in user's view choices. The layout loads them with the page. */
export const PATCH = withAuthApi(async (request, { user, supabase }) => {
  const text = await request.text();
  if (text.length > MAX_BODY_LENGTH) return apiError("Preferences payload too large", "PAYLOAD_TOO_LARGE", 400);

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return apiError("Invalid JSON body", "BAD_REQUEST", 400);
  }
  const parsed = PreferencesSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(parsed.error.issues[0]?.message || "Invalid preferences payload", "VALIDATION_ERROR", 400);
  }

  const { data: saved, error: readError } = await supabase
    .from("ui_preferences")
    .select("preferences")
    .eq("user_id", user.id)
    .maybeSingle<{ preferences: Record<string, unknown> | null }>();
  if (readError) return apiError(readError.message, "DATABASE_ERROR", 500);

  const preferences = { ...saved?.preferences, ...parsed.data };
  const { error } = await supabase.from("ui_preferences").upsert({ user_id: user.id, preferences }, { onConflict: "user_id" });
  if (error) return apiError(error.message, "DATABASE_ERROR", 500);
  return apiSuccess({ preferences });
});
