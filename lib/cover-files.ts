import { validateImageFile } from "@/lib/image-utils";

export const MAX_COVER_FILES = 100;
/** Before shrinking: a phone photo. What is stored is at most 1200 x 1800. */
const MAX_COVER_PHOTO_MB = 20;
const COVER_TYPES: readonly string[] = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export interface CoverMatch { bookId: string; title: string; author: string; hasCover: boolean }

/** "4622.jpg" and "4622 (1).JPG" both mean 4622. */
export function coverFileKey(name: string): string {
  return name.replace(/\.[^.]*$/, "").replace(/\s*\(\d+\)$/, "").trim();
}

export function coverFileError(file: File): string | null {
  if (!file.size) return "The file is empty.";
  if (/\.hei[cf]$/i.test(file.name)) return "iPhone HEIC photos are not supported. Save it as JPG first.";
  if (!COVER_TYPES.includes(file.type)) return "Unsupported file type. Use JPG, PNG, WEBP or GIF.";
  return validateImageFile(file, { maxMB: MAX_COVER_PHOTO_MB });
}

export interface CoverFile { file: File; match: CoverMatch | null; error: string | null }

/** Adds the reason each file cannot be used. One title takes one image: the first file wins. */
export function reviewCoverFiles(files: File[], matches: (CoverMatch | null)[]): CoverFile[] {
  const taken = new Map<string, string>();
  return files.map((file, index) => {
    const match = matches[index];
    const unusable = coverFileError(file);
    if (unusable) return { file, match, error: unusable };
    if (!match) return { file, match, error: `No copy has accession number "${coverFileKey(file.name)}", and no single title has it as its ISBN.` };
    const first = taken.get(match.bookId);
    if (first) return { file, match, error: `Same title as ${first}.` };
    taken.set(match.bookId, file.name);
    return { file, match, error: null };
  });
}
