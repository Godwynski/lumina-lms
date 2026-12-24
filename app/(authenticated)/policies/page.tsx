import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PolicyLayout } from "@/components/admin/policies/PolicyLayout";
import { getMe } from "@/lib/auth-helpers";
import PoliciesLoading from "./loading";

export const metadata = { title: "System Configuration" };

async function PoliciesPageContent() {
  const me = await getMe();
  if (!me) redirect("/");
  if (me.role !== "super_admin" && me.role !== "librarian") redirect("/dashboard");

  const [settings, categories] = await Promise.all([
    me.supabase.from("system_settings").select("key, value"),
    me.supabase.from("categories").select("id, name, slug, description, is_active, created_at").order("name"),
  ]);
  // Showing the defaults as if they were the saved settings would be worse than the error page.
  if (settings.error) throw settings.error;
  if (categories.error) throw categories.error;

  return <PolicyLayout role={me.role} settings={settings.data} categories={categories.data} />;
}

export default function PoliciesPage() {
  return (
    <Suspense fallback={<PoliciesLoading />}>
      <PoliciesPageContent />
    </Suspense>
  );
}
