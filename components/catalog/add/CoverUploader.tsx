"use client";

import { useState } from "react";
import { ImageIcon } from "lucide-react";
import { BookCover } from "@/components/common/BookCover";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { validateImageFile } from "@/lib/image-utils";

const COVER_TYPES = ["image/jpeg", "image/png", "image/webp", "image/jpg", "image/gif"] as const;
const MAX_COVER_MB = 5;

interface CoverUploaderProps {
  coverPreviewUrl: string | null;
  coverUrl: string;
  onCoverSelected: (file: File | null) => void;
}

export function CoverUploader({ coverPreviewUrl, coverUrl, onCoverSelected }: CoverUploaderProps) {
  const [uploadError, setUploadError] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <div className="sticky top-24 rounded-2xl border border-border/40 bg-card p-4 sm:p-6 shadow-sm">
        <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-foreground">
          <ImageIcon className="h-4 w-4 text-muted-foreground/70" />
          Book Cover
        </h2>

        <div className="relative mx-auto flex aspect-[2/3] w-full max-w-64 lg:[@container(min-width:42rem)]:max-w-none flex-col items-center justify-center overflow-hidden rounded-xl border border-border/30 bg-muted/20 group transition-all">
          <BookCover src={coverPreviewUrl || coverUrl} alt="Preview" className="transition-transform group-hover:scale-105" />
          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex items-center justify-center z-10">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-auto min-h-8 max-w-full whitespace-normal rounded-lg text-xs font-bold border border-white/20"
              onClick={() => (document.getElementById('file-upload') as HTMLInputElement).click()}
            >
              {(coverPreviewUrl || coverUrl) ? 'Change Image' : 'Upload Image'}
            </Button>
          </div>
        </div>

        <div className="mt-5 space-y-3">
          <input
            id="file-upload"
            aria-label="Book cover image"
            type="file"
            accept="image/jpeg, image/png, image/webp, image/jpg, image/gif"
            className="hidden"
            onChange={e => {
              const input = e.target;
              const file = input.files?.[0];
              if (!file) return;
              const error = validateImageFile(file, { maxMB: MAX_COVER_MB, allowedTypes: COVER_TYPES });
              if (error) {
                // Keep the current cover and say why the file was refused.
                setUploadError(error);
                toast.error(error);
                input.value = '';
                return;
              }
              setUploadError(null);
              onCoverSelected(file);
            }}
          />
          <Button
            type="button"
            variant="outline"
            className="w-full gap-2 rounded-xl text-xs font-bold border-border/40 transition-colors hover:bg-muted"
            onClick={() => (document.getElementById('file-upload') as HTMLInputElement).click()}
          >
            Upload File
          </Button>
          <p className="text-[0.6875rem] text-muted-foreground text-center font-medium">Supported: JPG, PNG, WEBP, GIF (Max 5MB)</p>
          {uploadError && (
            <p role="alert" className="text-center text-[0.6875rem] font-semibold text-destructive">{uploadError}</p>
          )}
        </div>
      </div>
    </div>
  );
}
