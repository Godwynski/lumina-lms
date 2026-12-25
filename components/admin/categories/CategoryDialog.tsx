"use client";

import type { Dispatch, SetStateAction } from "react";
import { FieldGroup } from "@/components/common/FieldGroup";
import { FittingInput } from "@/components/common/FittingInput";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toSlug } from "@/lib/utils";
import { CATEGORY_DESCRIPTION_MAX, CATEGORY_NAME_MAX, CATEGORY_SLUG_MAX } from "@/lib/validations/limits";

export interface CategoryFields {
  name: string;
  slug: string;
  description: string;
}

/** Adds a book category, or edits the one with `editingId`. */
export function CategoryDialog({ isOpen, onOpenChange, editingId, formData, setFormData, onSave, loading, isChanged = true }: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  editingId: string | null;
  formData: CategoryFields;
  setFormData: Dispatch<SetStateAction<CategoryFields>>;
  onSave: () => void;
  loading: boolean;
  isChanged?: boolean;
}) {
  // Such as "???": nothing in it can be part of a web address.
  const unusableName = formData.name.trim() !== "" && !toSlug(formData.slug || formData.name);
  const canSave = !loading && formData.name.trim() !== "" && !unusableName && (!editingId || isChanged);

  // A new category's slug follows its name until the slug is edited by hand. A saved slug
  // never changes by itself, so links to the category keep working.
  const changeName = (name: string) => setFormData((form) => {
    const slugFollowsName = !editingId && (form.slug === "" || form.slug === toSlug(form.name));
    return { ...form, name, slug: slugFollowsName ? toSlug(name) : form.slug };
  });

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(event) => { event.preventDefault(); if (canSave) onSave(); }} className="grid grid-cols-1 gap-5">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit Category" : "Add Category"}</DialogTitle>
            <DialogDescription>
              {editingId ? "Update existing category details." : "Create a new book category or classification."}
            </DialogDescription>
          </DialogHeader>
          <FieldGroup label="Category Name" htmlFor="name" hint="The public name for this book category or genre." count={{ used: formData.name.length, max: CATEGORY_NAME_MAX }}
            error={unusableName ? "Use at least one letter or number." : null}>
            <FittingInput autoFocus maxLength={CATEGORY_NAME_MAX} placeholder="e.g. Theoretical Physics" shortPlaceholder="e.g. Physics"
              value={formData.name} disabled={loading} onChange={(event) => changeName(event.target.value)} />
          </FieldGroup>
          <FieldGroup label="Web Link Text" htmlFor="slug" hint="The end of this category's web address (e.g. theoretical-physics). It is made from the category name." count={{ used: formData.slug.length, max: CATEGORY_SLUG_MAX }}>
            <FittingInput maxLength={CATEGORY_SLUG_MAX} placeholder="e.g. theoretical-physics" shortPlaceholder="e.g. physics" className="font-mono text-xs"
              value={formData.slug} disabled={loading} onChange={(event) => setFormData((form) => ({ ...form, slug: toSlug(event.target.value) }))} />
          </FieldGroup>
          <FieldGroup label="Description" htmlFor="description" hint="Optional summary of what kinds of books or materials belong in this category." count={{ used: formData.description.length, max: CATEGORY_DESCRIPTION_MAX }}>
            <FittingInput maxLength={CATEGORY_DESCRIPTION_MAX} placeholder="Brief summary of this category..." shortPlaceholder="Brief summary..."
              value={formData.description} disabled={loading} onChange={(event) => setFormData((form) => ({ ...form, description: event.target.value }))} />
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={loading} onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!canSave}>{loading ? "Saving..." : editingId ? "Save Changes" : "Add Category"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
