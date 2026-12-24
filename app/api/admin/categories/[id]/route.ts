import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { refreshCatalog } from "@/lib/catalog-cache";
import { toSlug } from "@/lib/utils";
import { CategoryUpdateSchema } from "@/lib/validations/api";
import { withAuthApi } from "@/lib/api-utils";

const refuse = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Renames, archives or restores a category. Fields left out keep their saved value. */
export const PUT = withAuthApi(async (request, { supabase, params }) => {
  const parsed = CategoryUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(parsed.error.issues[0]?.message || "Invalid category update", 400);
  const { id } = await params;

  const { data: existing, error: readError } = await supabase
    .from("categories")
    .select("name, slug, description, is_active")
    .eq("id", id)
    .maybeSingle();
  if (readError) throw readError;
  if (!existing) return refuse("Category not found", 404);

  const next = { ...existing, ...parsed.data };
  next.slug = toSlug(next.slug || next.name);
  if (!next.name || !next.slug) return refuse("name and slug are required", 400);

  // Archiving a category still used by active books would hide them from the category filter (P6-POL-015).
  if (existing.is_active && !next.is_active) {
    const { count, error } = await supabase
      .from("books")
      .select("id", { count: "exact", head: true })
      .eq("category_id", id)
      .eq("is_active", true);
    if (error) throw error;
    if (count) {
      return refuse(`${count} active ${count === 1 ? "book uses" : "books use"} this category. Move them to another category first.`, 409);
    }
  }

  const { data, error } = await supabase.from("categories").update(next).eq("id", id).select().single();
  if (error?.code === "23505") return refuse("A category with this name or slug already exists.", 409);
  if (error) throw error;

  refreshCatalog({ categories: true });
  revalidatePath("/inventory", "page");
  return NextResponse.json(data);
}, { allowedRoles: ["super_admin", "librarian"] });
