"use client";

import { startTransition, useState } from "react";
import { useRouter } from "next/navigation";
import { Edit3, Layers, Plus, Save, X } from "lucide-react";
import { toast } from "sonner";
import { OverflowActionsMenu } from "@/components/common/OverflowActionsMenu";
import { Button } from "@/components/ui/button";
import { sendJson } from "@/lib/send-json";
import { toSlug } from "@/lib/utils";
import type { Category } from "@/types/admin";
import { CategoryDialog, type CategoryFields } from "./categories/CategoryDialog";
import { CategoryItem, CategoryRowEditor } from "./categories/CategoryItem";

const fieldsOf = (category?: Category): CategoryFields =>
  ({ name: category?.name ?? "", slug: category?.slug ?? "", description: category?.description ?? "" });
const sameFields = (a: CategoryFields, b: CategoryFields) =>
  a.name.trim() === b.name.trim() && a.slug === b.slug && a.description.trim() === b.description.trim();

/** Adds, edits, archives and restores book categories, one at a time or all at once. */
export function CategoryManagement({ initialCategories }: { initialCategories: Category[] }) {
  const router = useRouter();
  const [categories, setCategories] = useState(initialCategories);
  // A live refresh brings a new list; it replaces this one, while typed edits stay.
  const [source, setSource] = useState(initialCategories);
  if (source !== initialCategories) {
    setSource(initialCategories);
    setCategories(initialCategories);
  }

  // What has been typed per category, or null outside Bulk Management.
  const [drafts, setDrafts] = useState<Record<string, CategoryFields> | null>(null);
  const [loading, setLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState(fieldsOf());

  const changed = categories.filter((category) => drafts?.[category.id] && !sameFields(drafts[category.id], fieldsOf(category)));

  /** Saves one category and shows the row the server returned. */
  async function save(id: string | null, body: Partial<Category>, failure: string) {
    const saved = await sendJson<Category>(id ? `/api/admin/categories/${id}` : "/api/admin/categories", id ? "PUT" : "POST", body, failure);
    setCategories((list) => id ? list.map((category) => category.id === id ? saved : category) : [...list, saved]);
  }

  async function run(work: () => Promise<void>, done: string) {
    setLoading(true);
    try {
      await work();
      toast.success(done);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the category");
      return false;
    } finally {
      setLoading(false);
      startTransition(() => router.refresh());
    }
  }

  const openDialog = (category?: Category) => {
    setFormData(fieldsOf(category));
    setEditingId(category?.id ?? null);
    setDialogOpen(true);
  };

  const saveDialog = async () => {
    const slug = toSlug(formData.slug || formData.name);
    if (!slug) {
      toast.error("Label and identifier are required");
      return;
    }
    // No is_active here: editing an archived category must not restore it.
    const saved = await run(
      () => save(editingId, { ...formData, slug }, editingId ? "Failed to update category" : "Failed to create category"),
      editingId ? "Category updated successfully" : "Category added successfully",
    );
    if (saved) setDialogOpen(false);
  };

  const archive = (id: string) => {
    const name = categories.find((category) => category.id === id)?.name;
    if (!window.confirm(`Archive "${name}"? It will be hidden from the catalog filters.`)) return;
    void run(() => save(id, { is_active: false }, "Failed to archive category"), "Category archived");
  };

  const saveAll = async () => {
    const saved = await run(async () => {
      for (const { id, name } of changed) await save(id, drafts![id], `Failed to save ${name}`);
    }, `Updated ${changed.length} ${changed.length === 1 ? "category" : "categories"}`);
    if (saved) setDrafts(null);
  };

  const editing = categories.find((category) => category.id === editingId);

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Layers className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-foreground">
            {categories.length} Registered {categories.length === 1 ? "Category" : "Categories"}
          </h2>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto">
          {drafts ? (
            <>
              {changed.length > 0 && <span className="text-xs font-medium text-primary">{changed.length} changed</span>}
              <Button variant="ghost" size="sm" disabled={loading} onClick={() => setDrafts(null)}><X /> Discard</Button>
              <Button size="sm" disabled={loading || changed.length === 0} onClick={() => void saveAll()}>
                <Save /> {loading ? "Saving..." : "Save Changes"}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="sm" className="hidden lg:inline-flex" onClick={() => setDrafts({})}><Edit3 /> Bulk Management</Button>
              <Button size="sm" className="flex-1 lg:flex-none" onClick={() => openDialog()}><Plus /> Add Category</Button>
              <OverflowActionsMenu
                label="Category actions"
                className="lg:hidden"
                actions={[{ id: "bulk-management", label: "Bulk Management", icon: Edit3, onSelect: () => setDrafts({}) }]}
              />
            </>
          )}
        </div>
      </div>

      {categories.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border/60 bg-muted/10 p-12 text-center">
          <h3 className="mb-1 text-sm font-semibold text-foreground">No categories defined</h3>
          <p className="mx-auto max-w-xs text-xs text-muted-foreground">Add your first category to organize the catalog.</p>
        </div>
      ) : (
        <ul className="grid min-w-0 gap-2.5">
          {categories.map((category) => drafts ? (
            <CategoryRowEditor
              key={category.id}
              fields={drafts[category.id] ?? fieldsOf(category)}
              isChanged={changed.includes(category)}
              disabled={loading}
              onChange={(change) => setDrafts((all) => ({ ...all, [category.id]: { ...(all?.[category.id] ?? fieldsOf(category)), ...change } }))}
            />
          ) : (
            <CategoryItem
              key={category.id}
              category={category}
              onEdit={openDialog}
              onArchive={archive}
              onRestore={(id) => void run(() => save(id, { is_active: true }, "Failed to restore category"), "Category restored")}
            />
          ))}
        </ul>
      )}

      <CategoryDialog
        isOpen={dialogOpen}
        onOpenChange={setDialogOpen}
        editingId={editingId}
        formData={formData}
        setFormData={setFormData}
        onSave={() => void saveDialog()}
        loading={loading}
        isChanged={!editing || !sameFields(formData, fieldsOf(editing))}
      />
    </div>
  );
}
