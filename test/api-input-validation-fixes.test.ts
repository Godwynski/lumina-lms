// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockSupabaseClient, type MockSupabaseClientHelper } from "./mocks/supabase";

const { mockCreateClient, mockCreateAdminClient } = vi.hoisted(() => ({
  mockCreateClient: vi.fn(),
  mockCreateAdminClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: mockCreateClient }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mockCreateAdminClient }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { PATCH as usersPatch } from "@/app/api/users/route";

const PHONE_MESSAGE = "Contact number must start with 09 and have 11 digits.";

function signInAsAdmin(supabase: MockSupabaseClientHelper, target: Record<string, unknown>) {
  supabase.auth.getUser.mockResolvedValue({
    data: { user: { id: "adm-1", email: "admin@alabang.sti.edu.ph", app_metadata: { role: "super_admin" }, user_metadata: {} } },
    error: null,
  });
  supabase.getTableBuilder("profiles").single
    .mockResolvedValueOnce({ data: { id: "adm-1", role: "super_admin", status: "ACTIVE", email: "admin@alabang.sti.edu.ph" }, error: null })
    .mockResolvedValueOnce({ data: target, error: null });
}

const patch = (body: Record<string, unknown>) =>
  usersPatch(new Request("http://localhost/api/users", { method: "PATCH", body: JSON.stringify(body) }));

const target = {
  id: "stu-1",
  full_name: "Juan Dela Cruz",
  email: "juan.123456@alabang.sti.edu.ph",
  role: "patron",
  status: "ACTIVE",
  patron_type: "student",
  department: "BS Information Technology",
  student_id: "STU-123456",
  address: "Alabang",
  phone: "09171234567",
  permissions: {},
};

describe("PATCH /api/users input rules", () => {
  let supabase: MockSupabaseClientHelper;
  let admin: MockSupabaseClientHelper;

  beforeEach(() => {
    vi.clearAllMocks();
    supabase = createMockSupabaseClient();
    admin = createMockSupabaseClient();
    mockCreateClient.mockResolvedValue(supabase.client);
    mockCreateAdminClient.mockReturnValue(admin.client);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("cleans a pasted mobile number (+63, spaces, dashes) to 09XXXXXXXXX", async () => {
    signInAsAdmin(supabase, target);
    admin.setRpcResponse({ ...target, phone: "09181112222" }, null, "admin_update_profile");
    const res = await patch({ id: "stu-1", phone: "+63 918-111-2222" });
    expect(res.status).toBe(200);
    expect(admin.rpc).toHaveBeenLastCalledWith("admin_update_profile", {
      p_actor_id: "adm-1",
      p_target_id: "stu-1",
      p_updates: { phone: "09181112222" },
    });
  });

  it.each(["0917123456", "1234567", "08171234567", "091712345678"])(
    "refuses a new contact number %s that is not 09 + 11 digits",
    async (phone) => {
      signInAsAdmin(supabase, target);
      const res = await patch({ id: "stu-1", phone });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe(PHONE_MESSAGE);
      expect(admin.rpc).not.toHaveBeenCalled();
    }
  );

  it("refuses letters in a contact number", async () => {
    signInAsAdmin(supabase, target);
    const res = await patch({ id: "stu-1", phone: "0917abc4567" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(PHONE_MESSAGE);
  });

  it("keeps an older saved number when other fields change, and allows clearing it", async () => {
    const legacy = { ...target, phone: "8123456" };
    signInAsAdmin(supabase, legacy);
    admin.setRpcResponse({ ...legacy, full_name: "Juan D. Cruz" }, null, "admin_update_profile");
    const res = await patch({ id: "stu-1", name: "Juan D. Cruz", phone: "8123456" });
    expect(res.status).toBe(200);
    expect(admin.rpc).toHaveBeenLastCalledWith("admin_update_profile", expect.objectContaining({
      p_updates: { full_name: "Juan D. Cruz", phone: "8123456" },
    }));

    signInAsAdmin(supabase, legacy);
    admin.setRpcResponse({ ...legacy, phone: null }, null, "admin_update_profile");
    const cleared = await patch({ id: "stu-1", phone: "" });
    expect(cleared.status).toBe(200);
    expect(admin.rpc).toHaveBeenLastCalledWith("admin_update_profile", expect.objectContaining({ p_updates: { phone: null } }));
  });

  it("saves a typed patron ID in capitals, the system's own format", async () => {
    signInAsAdmin(supabase, { ...target, student_id: null });
    admin.setRpcResponse({ ...target, student_id: "FAC-JUAN.CRUZ" }, null, "admin_update_profile");
    const res = await patch({ id: "stu-1", student_id: "  fac-juan.cruz " });
    expect(res.status).toBe(200);
    expect(admin.rpc).toHaveBeenLastCalledWith("admin_update_profile", expect.objectContaining({
      p_updates: { student_id: "FAC-JUAN.CRUZ" },
    }));
  });

  it.each(["STU 123", "STU-123/4", "x".repeat(41)])("refuses the new patron ID %s", async (studentId) => {
    signInAsAdmin(supabase, target);
    const res = await patch({ id: "stu-1", student_id: studentId });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Patron ID can use up to 40 letters, numbers, dots, dashes or underscores");
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("keeps an older patron ID in another format when other fields change", async () => {
    const legacy = { ...target, student_id: "stu 2019/7" };
    signInAsAdmin(supabase, legacy);
    admin.setRpcResponse({ ...legacy, full_name: "Juan D. Cruz" }, null, "admin_update_profile");
    const res = await patch({ id: "stu-1", name: "Juan D. Cruz", student_id: "stu 2019/7" });
    expect(res.status).toBe(200);
    expect(admin.rpc).toHaveBeenLastCalledWith("admin_update_profile", expect.objectContaining({
      p_updates: { full_name: "Juan D. Cruz", student_id: "STU 2019/7" },
    }));
  });

  it("explains a patron ID that another account already uses", async () => {
    signInAsAdmin(supabase, target);
    admin.setRpcResponse(null, { code: "23505", message: 'duplicate key value violates unique constraint "profiles_student_id_key"' }, "admin_update_profile");
    const res = await patch({ id: "stu-1", student_id: "STU-654321" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "DUPLICATE_PATRON_ID", error: "That patron ID is already used by another account." });
  });

  it("accepts account statuses in any letter case and refuses unknown ones", async () => {
    signInAsAdmin(supabase, target);
    admin.setRpcResponse({ ...target, status: "INACTIVE" }, null, "admin_update_profile");
    expect((await patch({ id: "stu-1", status: "inactive" })).status).toBe(200);
    expect(admin.rpc).toHaveBeenLastCalledWith("admin_update_profile", expect.objectContaining({ p_updates: { status: "INACTIVE" } }));

    admin.rpc.mockClear();
    signInAsAdmin(supabase, target);
    const res = await patch({ id: "stu-1", status: "BANNED" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Choose a valid account status");
    expect(admin.rpc).not.toHaveBeenCalled();
  });
});
