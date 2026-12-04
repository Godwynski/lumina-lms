"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2, Layers, Type, Hash, AlignLeft, Check, HelpCircle } from "lucide-react";
import { cn, toSlug } from "@/lib/utils";
import { CATEGORY_DESCRIPTION_MAX, CATEGORY_NAME_MAX, CATEGORY_SLUG_MAX } from "@/lib/validations/api";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

interface CategoryFormData {
  name: string;
  slug: string;
  description: string;
}

interface CategoryDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  editingId: string | null;
  formData: CategoryFormData;
  setFormData: React.Dispatch<React.SetStateAction<CategoryFormData>>;
  onSave: () => void;
  loading: boolean;
  error: string | null;
  isChanged?: boolean;
}

/**
 * Minimalist dialog for creating or editing a book category.
 */
export function CategoryDialog({
  isOpen,
  onOpenChange,
  editingId,
  formData,
  setFormData,
  onSave,
  loading,
  error,
  isChanged = true,
}: CategoryDialogProps) {
  useEffect(() => {
    if (error) {
      toast.error(error);
    }
  }, [error]);

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl border-border bg-background p-0 shadow-xl sm:max-w-md overflow-hidden">
        <TooltipProvider>
          <div className="p-6 space-y-6">
            <DialogHeader className="space-y-3">
              <div className="flex items-center justify-between pr-8">
                <div className="h-10 w-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary border border-primary/20">
                  <Layers className="h-5 w-5" />
                </div>
                <div className="px-2.5 py-0.5 rounded-lg bg-muted border border-border/50 text-xs font-medium text-muted-foreground">
                  Book Categories
                </div>
              </div>
              <div className="space-y-1">
                <DialogTitle className="text-xl font-bold tracking-tight text-foreground">
                  {editingId ? "Edit Category" : "Add Category"}
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground font-medium">
                  {editingId ? "Update existing category details." : "Create a new book category or classification."}
                </DialogDescription>
              </div>
            </DialogHeader>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex justify-between items-center px-0.5">
                  <div className="flex items-center gap-1.5">
                    <Label htmlFor="name" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Type className="h-3.5 w-3.5 text-muted-foreground" />
                      Category Name
                    </Label>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button type="button" className="grid size-6 place-items-center text-muted-foreground hover:text-foreground transition-colors rounded" aria-label="Category Name info">
                          <HelpCircle className="h-3.5 w-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-[240px] text-xs font-normal">
                        The public name for this book category or genre.
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <span className={cn(
                    "text-xs font-medium tabular-nums",
                    formData.name.length > CATEGORY_NAME_MAX ? "text-rose-500 font-bold" : "text-muted-foreground"
                  )}>
                    {formData.name.length}/{CATEGORY_NAME_MAX}
                  </span>
                </div>
                <Input
                  id="name"
                  autoFocus
                  maxLength={CATEGORY_NAME_MAX}
                  placeholder="e.g. Theoretical Physics"
                  value={formData.name}
                  onChange={(e) =>
                    setFormData((p) => {
                      const nextName = e.target.value;
                      // New categories: the slug follows the name until the user
                      // edits the slug by hand. Existing slugs are never changed
                      // automatically, so category links stay stable.
                      const slugIsAuto = !editingId && (p.slug === "" || p.slug === toSlug(p.name));
                      return {
                        ...p,
                        name: nextName,
                        slug: slugIsAuto ? toSlug(nextName) : p.slug,
                      };
                    })
                  }
                  disabled={loading}
                  className={cn(
                    "h-10 rounded-lg bg-background border-border text-sm font-medium focus:ring-2 focus:ring-primary/20 transition-all",
                    formData.name.length > CATEGORY_NAME_MAX && "border-rose-500 focus:ring-rose-500/20"
                  )}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between items-center px-0.5">
                  <div className="flex items-center gap-1.5">
                    <Label htmlFor="slug" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Hash className="h-3.5 w-3.5 text-muted-foreground" />
                      Slug (URL Identifier)
                    </Label>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button type="button" className="grid size-6 place-items-center text-muted-foreground hover:text-foreground transition-colors rounded" aria-label="Slug info">
                          <HelpCircle className="h-3.5 w-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-[240px] text-xs font-normal">
                        The web address text for this category (e.g. theoretical-physics). Automatically generated from the category name.
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <span className={cn(
                    "text-xs font-medium tabular-nums",
                    formData.slug.length > CATEGORY_SLUG_MAX ? "text-rose-500 font-bold" : "text-muted-foreground"
                  )}>
                    {formData.slug.length}/{CATEGORY_SLUG_MAX}
                  </span>
                </div>
                <Input
                  id="slug"
                  maxLength={CATEGORY_SLUG_MAX}
                  placeholder="e.g. theoretical-physics"
                  value={formData.slug}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, slug: toSlug(e.target.value) }))
                  }
                  disabled={loading}
                  className={cn(
                    "h-10 rounded-lg bg-background border-border text-xs font-mono font-medium focus:ring-2 focus:ring-primary/20 transition-all",
                    formData.slug.length > CATEGORY_SLUG_MAX && "border-rose-500 focus:ring-rose-500/20"
                  )}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between items-center px-0.5">
                  <div className="flex items-center gap-1.5">
                    <Label htmlFor="description" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <AlignLeft className="h-3.5 w-3.5 text-muted-foreground" />
                      Description
                    </Label>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button type="button" className="grid size-6 place-items-center text-muted-foreground hover:text-foreground transition-colors rounded" aria-label="Description info">
                          <HelpCircle className="h-3.5 w-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right" className="max-w-[240px] text-xs font-normal">
                        Optional summary explaining what kinds of books or materials belong in this category.
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <span className={cn(
                    "text-xs font-medium tabular-nums",
                    formData.description.length > CATEGORY_DESCRIPTION_MAX ? "text-rose-500 font-bold" : "text-muted-foreground"
                  )}>
                    {formData.description.length}/{CATEGORY_DESCRIPTION_MAX}
                  </span>
                </div>
                <Input
                  id="description"
                  maxLength={CATEGORY_DESCRIPTION_MAX}
                  placeholder="Brief summary of this category..."
                  value={formData.description}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, description: e.target.value }))
                  }
                  disabled={loading}
                  className={cn(
                    "h-10 rounded-lg bg-background border-border text-sm font-medium focus:ring-2 focus:ring-primary/20 transition-all",
                    formData.description.length > CATEGORY_DESCRIPTION_MAX && "border-rose-500 focus:ring-rose-500/20"
                  )}
                />
              </div>
            </div>
          </div>
        </TooltipProvider>

        <div className="p-6 pt-0 flex gap-3">
          <Button
            onClick={() => onOpenChange(false)}
            variant="outline"
            disabled={loading}
            className="flex-1 h-10 rounded-lg text-sm font-medium border-border hover:bg-muted/50 transition-all"
          >
            Cancel
          </Button>
          <Button
            onClick={onSave}
            disabled={
              loading ||
              formData.name.length > CATEGORY_NAME_MAX ||
              formData.slug.length > CATEGORY_SLUG_MAX ||
              formData.description.length > CATEGORY_DESCRIPTION_MAX ||
              !formData.name.trim() ||
              (editingId !== null && !isChanged)
            }
            className="flex-[1.5] h-10 rounded-lg text-sm font-semibold shadow-sm transition-all"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
            ) : (
              <Check className="h-4 w-4 mr-2" />
            )}
            {editingId ? "Save Changes" : "Add Category"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
