import { validateImageFile } from "@/lib/image-utils";

/** Before shrinking: a phone photo. What is stored is at most 1200 x 1800. */
const MAX_COVER_PHOTO_MB = 20;
const COVER_TYPES: readonly string[] = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export function coverFileError(file: File): string | null {
  if (!file.size) return "The file is empty.";
  if (/\.hei[cf]$/i.test(file.name)) return "iPhone HEIC photos are not supported. Save it as JPG first.";
  if (!COVER_TYPES.includes(file.type)) return "Unsupported file type. Use JPG, PNG, WEBP or GIF.";
  return validateImageFile(file, { maxMB: MAX_COVER_PHOTO_MB });
}
