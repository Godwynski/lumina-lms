"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { Camera, Loader2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { loadClient } from "@/lib/supabase/lazy-client";
import { updateAvatarUrl, removeAvatar } from "@/lib/actions/profile";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { bustAvatarCache } from "@/lib/utils/avatar-cache";
import { errorText } from "@/lib/action-error";
import { hasImageSignature, validateImageFile } from "@/lib/image-utils";

const ImageCropper = dynamic(
  () => import("./ImageCropper").then((mod) => mod.ImageCropper),
  { ssr: false }
);

const MAX_AVATAR_MB = 5;

interface AvatarManagerProps {
  initialAvatarUrl: string | null;
  fullName: string | null;
}

export function AvatarManager({ initialAvatarUrl, fullName }: AvatarManagerProps) {
  const router = useRouter();
  const [isUploading, setIsUploading] = useState(false);
  const [tempImage, setTempImage] = useState<string | null>(null);
  const [fileProblem, setFileProblem] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { profile } = usePreferences();

  // Use the realtime profile avatar if available, otherwise fallback to initial
  const rawAvatarUrl = profile?.avatar_url ?? initialAvatarUrl;
  const avatarUrl = bustAvatarCache(rawAvatarUrl, profile?.updated_at);

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    // Reset input value so the same file can be selected again
    if (fileInputRef.current) fileInputRef.current.value = '';
    setFileProblem("");

    // Check type and size before reading the file so an oversized photo never reaches the cropper.
    const validationError = validateImageFile(file, { maxMB: MAX_AVATAR_MB });
    if (validationError) {
      setFileProblem(validationError);
      return;
    }
    // A renamed non-image (e.g. notes.txt saved as photo.png) would open a blank cropper.
    if (!(await hasImageSignature(file))) {
      setFileProblem("This file is not a readable image. Choose a JPG, PNG, GIF or WebP photo.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setTempImage(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleCropComplete = async (croppedBlob: Blob) => {
    setTempImage(null);
    
    try {
      setIsUploading(true);

      const supabase = await loadClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      // 1. Upload the new cropped and resized blob
      const filePath = `${user.id}/${Date.now()}.jpg`;

      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(filePath, croppedBlob, {
          contentType: 'image/jpeg',
          upsert: true,
        });

      if (uploadError) throw uploadError;

      // 2. Get Public URL
      const { data: { publicUrl } } = supabase.storage
        .from("avatars")
        .getPublicUrl(filePath);

      // 3. Update Profile Table
      const saved = await updateAvatarUrl(publicUrl);
      if (!saved.success) throw new Error(saved.error);

      // Keep card.webp: the server saves the processed profile picture there.
      const { data: existingFiles } = await supabase.storage
        .from("avatars")
        .list(user.id);
      const filesToRemove = (existingFiles ?? [])
        .filter((f) => /^\d+\.jpg$/.test(f.name))
        .map((f) => `${user.id}/${f.name}`)
        .filter((p) => p !== filePath);
      if (filesToRemove.length > 0) {
        await supabase.storage.from("avatars").remove(filesToRemove);
      }

      router.refresh();
      toast.success("Profile picture updated.");
    } catch (error: unknown) {
      console.error("Upload error:", error);
      const message = errorText(error, "Failed to update profile picture.");
      toast.error(message);
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemove = async () => {
    if (!window.confirm("Remove your profile photo?")) return;
    try {
      setIsUploading(true);
      const removed = await removeAvatar();
      if (!removed.success) throw new Error(removed.error);
      // Delete the uploaded photos; card.webp stays (the server owns it).
      const supabase = await loadClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: files } = await supabase.storage.from("avatars").list(user.id);
        const photos = (files ?? []).filter((f) => /^\d+\.jpg$/.test(f.name)).map((f) => `${user.id}/${f.name}`);
        if (photos.length > 0) await supabase.storage.from("avatars").remove(photos);
      }
      router.refresh();
      toast.success("Profile picture removed.");
    } catch (error: unknown) {
      toast.error(errorText(error, "Failed to remove profile picture."));
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-4 w-full sm:w-44 lg:[@container(min-width:42rem)]:w-full shrink-0 group/avatar">
      <div className="relative max-w-full">
        <Avatar className="aspect-square h-auto w-32 max-w-full rounded-2xl border-4 border-background shadow-md transition-transform duration-500 group-hover/avatar:scale-[1.02]">
          <AvatarImage src={avatarUrl || undefined} alt={fullName || "Profile"} className="object-cover" />
          <AvatarFallback className="rounded-2xl bg-muted text-2xl font-bold text-muted-foreground">
            {(fullName || "U").charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>

        {/* Upload Overlay */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          className={cn(
            "absolute inset-0 flex flex-col items-center justify-center bg-black/75 rounded-2xl opacity-0 group-hover/avatar:opacity-100 focus-visible:opacity-100 transition-all duration-300 backdrop-blur-[2px]",
            isUploading && "opacity-100 bg-black/60 cursor-not-allowed"
          )}
        >
          {isUploading ? (
            <><Loader2 className="h-8 w-8 text-white animate-spin" /><span className="sr-only">Uploading photo</span></>
          ) : (
            <>
              <Camera className="h-7 w-7 text-white mb-1" />
              <span className="text-xs font-semibold text-white">Change photo</span>
            </>
          )}
        </button>
      </div>
      
      <div className="text-center space-y-1">
        <p className="text-xs font-semibold text-foreground">Profile photo</p>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          className="tap-area text-xs text-primary font-medium hover:underline disabled:opacity-50"
        >
          {isUploading ? "Processing..." : "Click to update photo"}
        </button>
        {fileProblem && <p role="alert" className="!mt-3 text-xs font-medium text-destructive">{fileProblem}</p>}
        {rawAvatarUrl && !isUploading && (
          <button
            type="button"
            onClick={() => void handleRemove()}
            className="tap-area !mt-3 block w-full text-xs text-muted-foreground font-medium hover:text-destructive hover:underline"
          >
            Remove photo
          </button>
        )}
      </div>

      <input 
        type="file"
        ref={fileInputRef}
        className="hidden"
        aria-label="Upload profile photo"
        accept="image/*"
        onChange={handleFileSelect}
      />

      {tempImage && (
        <ImageCropper 
          image={tempImage} 
          onCropComplete={handleCropComplete} 
          onCancel={() => setTempImage(null)} 
        />
      )}
    </div>
  );
}
