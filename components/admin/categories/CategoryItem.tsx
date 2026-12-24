"use client";

import { Archive, Edit2, RotateCcw } from "lucide-react";
import { FieldGroup } from "@/components/common/FieldGroup";
import { Hint } from "@/components/common/Hint";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn, toSlug } from "@/lib/utils";
import { CATEGORY_DESCRIPTION_MAX, CATEGORY_NAME_MAX, CATEGORY_SLUG_MAX } from "@/lib/validations/limits";
import type { Category } from "@/types/admin";
import type { CategoryFields } from "./CategoryDialog";

const ROW = "rounded-xl border border-border/60 bg-card p-4";

/** One category in the list. */
export function CategoryItem({ category, onEdit, onArchive, onRestore }: {
  category: Category;
  onEdit: (category: Category) => void;
  onArchive: (id: string) => void;
  onRestore: (id: string) => void;
}) {
  return (
    <li className={cn(ROW, "flex flex-wrap items-center gap-2", !category.is_active && "bg-muted/20")}>
      <div className="min-w-0 flex-1 basis-36 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-foreground">{category.name}</h3>
          {!category.is_active && <Badge variant="outline">Archived</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
          <span className="rounded-md border border-primary/10 bg-primary/5 px-2 py-0.5 font-mono text-[0.6875rem] text-primary">{category.slug}</span>
          {category.description && <p className="min-w-0 break-words">{category.description}</p>}
        </div>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Hint text="Change this category's name, web link, or summary.">
          <Button type="button" variant="ghost" size="icon" onClick={() => onEdit(category)} aria-label="Edit category"><Edit2 /></Button>
        </Hint>
        {category.is_active ? (
          <Hint text="Hide this category from the public book catalog without deleting past records.">
            <Button type="button" variant="ghost" size="icon" onClick={() => onArchive(category.id)} aria-label="Archive category" className="hover:bg-destructive/10 hover:text-destructive"><Archive /></Button>
          </Hint>
        ) : (
          <Hint text="Reactivate this category so students and staff can browse it again.">
            <Button type="button" variant="ghost" size="icon" onClick={() => onRestore(category.id)} aria-label="Restore category"><RotateCcw /></Button>
          </Hint>
        )}
      </div>
    </li>
  );
}

/** The same category as a row of boxes, for Bulk Management. */
export function CategoryRowEditor({ fields, isChanged, disabled, onChange }: {
  fields: CategoryFields;
  isChanged: boolean;
  disabled: boolean;
  onChange: (change: Partial<CategoryFields>) => void;
}) {
  return (
    <li className={cn(ROW, "grid gap-4 md:grid-cols-3", isChanged && "border-primary/40 bg-primary/5")}>
      <FieldGroup label="Category Name">
        <Input maxLength={CATEGORY_NAME_MAX} placeholder="Category Name" value={fields.name} disabled={disabled}
          onChange={(event) => onChange({ name: event.target.value })} />
      </FieldGroup>
      <FieldGroup label="Slug (URL Identifier)">
        <Input maxLength={CATEGORY_SLUG_MAX} placeholder="slug-identifier" className="font-mono text-xs" value={fields.slug} disabled={disabled}
          onChange={(event) => onChange({ slug: toSlug(event.target.value) })} />
      </FieldGroup>
      <FieldGroup label="Description">
        <Input maxLength={CATEGORY_DESCRIPTION_MAX} placeholder="Optional description" value={fields.description} disabled={disabled}
          onChange={(event) => onChange({ description: event.target.value })} />
      </FieldGroup>
      {isChanged && <Badge variant="secondary" className="justify-self-start md:col-span-3">Modified</Badge>}
    </li>
  );
}
