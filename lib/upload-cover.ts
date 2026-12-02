import { compressImage } from "@/lib/image-utils";

/** Shrinks a picked image, or hands over a web address, and returns the stored cover's URL. */
export async function uploadCover(source: File | string): Promise<string> {
  const form = new FormData();
  if (typeof source === "string") form.append("url", source);
  else {
    const image = await compressImage(source, { maxDimension: 1200, quality: 0.8, type: "image/webp" });
    form.append("file", new File([image], "cover.webp", { type: "image/webp" }));
  }
  const response = await fetch("/api/upload", { method: "POST", body: form });
  let result: { cover_url?: string; error?: string };
  try {
    result = await response.json();
  } catch {
    if (response.status === 413) throw new Error("Image is too large. Even after compression, it exceeds the 5MB server limit.");
    throw new Error(`Upload failed with status ${response.status}`);
  }
  if (!response.ok || !result.cover_url) throw new Error(result.error || "Upload failed");
  return result.cover_url;
}
