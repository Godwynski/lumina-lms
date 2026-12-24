import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { refreshCatalog } from "@/lib/catalog-cache";
import { withAuthApi } from "@/lib/api-utils";
import { toSlug } from "@/lib/utils";
import { CategoryCreateSchema } from "@/lib/validations/api";

const refuse = (error: string, status: number) => NextResponse.json({ error }, { status });

export const POST = withAuthApi(async (request, { supabase }) => {
  const parsed = CategoryCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse(parsed.error.issues[0]?.message || "name and slug are required", 400);

  const { name, slug, description } = parsed.data;
  const { data, error } = await supabase
    .from("categories")
    .insert([{ name, slug: toSlug(slug || name), description, is_active: true }])
    .select()
    .single();
  if (error?.code === "23505") return refuse("A category with this name or slug already exists.", 409);
  if (error) throw error;

  refreshCatalog({ categories: true });
  revalidatePath("/inventory", "page");
  return NextResponse.json(data, { status: 201 });
}, { allowedRoles: ["super_admin", "librarian"] });
