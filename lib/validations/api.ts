import { z } from "zod";
import { BOOK_CONDITIONS, MAX_CONDITION_REMARKS, needsConditionRemarks } from "@/lib/book-condition";
import { isValidPhoneNumber, normalizePhoneNumber, PHONE_NUMBER_MESSAGE } from "@/lib/input-sanitizers";
import { CATEGORY_DESCRIPTION_MAX, CATEGORY_NAME_MAX, CATEGORY_SLUG_MAX } from "./limits";

/** Every status a profile can hold (the database CHECK); the route rejects the retired ones for new changes. */
const ACCOUNT_STATUSES = new Set(["PENDING", "ACTIVE", "INACTIVE", "SUSPENDED", "ARCHIVED", "GRADUATED", "DELETED"]);

export const PATRON_ID_MESSAGE = "Patron ID can use up to 40 letters, numbers, dots, dashes or underscores";

/** The format the system gives patron IDs (STU-123456, FAC-JUAN.CRUZ), after uppercasing. */
export function isValidPatronId(value: string): boolean {
  return /^[A-Z0-9._-]{1,40}$/.test(value);
}

export const PatronTypeSchema = z.enum(["student", "faculty"]);

export const UserPatchSchema = z.object({
  id: z.string().trim().min(1, "User ID is required"),
  name: z.string().trim().min(1, "Display name cannot be empty").max(120, "Display name must be 120 characters or fewer").optional(),
  email: z.string().trim().email().optional(),
  role: z.string().optional(),
  patron_type: PatronTypeSchema.optional(),
  status: z
    .string()
    .trim()
    .toUpperCase()
    .refine((value) => ACCOUNT_STATUSES.has(value), { message: "Choose a valid account status" })
    .optional(),
  department: z.string().trim().max(120, "Department must be 120 characters or fewer").nullable().optional(),
  // Saved in the system's own format (STU-123456, FAC-JUAN.CRUZ): uppercase, so scans and typed IDs match.
  // The route checks the format when the ID changes (isValidPatronId), so an older ID never blocks other edits.
  student_id: z.string().trim().toUpperCase().nullable().optional(),
  permissions: z.record(z.string(), z.boolean()).or(z.array(z.string())).optional(),
  address: z.string().trim().max(250, "Address must be 250 characters or fewer").nullable().optional(),
  // Digits only here; the route also requires 09 + 11 digits whenever the number changes,
  // so an older saved number does not block other edits to the same account.
  phone: z
    .string()
    .transform(normalizePhoneNumber)
    .refine((v) => v === "" || /^\d{1,15}$/.test(v), { message: PHONE_NUMBER_MESSAGE })
    .nullable()
    .optional(),
});

export const OnboardingSchema = z
  .object({
    address: z.string().trim().min(1, "Address is required").max(250, "Address must be 250 characters or fewer"),
    phone: z
      .string()
      .transform(normalizePhoneNumber)
      .refine((v) => v.length > 0, { message: "Contact number is required" })
      .refine((v) => v.length === 0 || isValidPhoneNumber(v), { message: PHONE_NUMBER_MESSAGE }),
    patron_type: PatronTypeSchema.optional().default("student"),
    department: z.string().trim().max(120).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.patron_type === "student" && !val.department?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["department"],
        message: "Academic program is required for students",
      });
    }
  });

export const CategoryCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(CATEGORY_NAME_MAX),
  slug: z.string().trim().max(CATEGORY_SLUG_MAX).optional(),
  description: z.string().trim().max(CATEGORY_DESCRIPTION_MAX).optional().nullable(),
});

export const CategoryUpdateSchema = z.object({
  name: z.string().trim().min(1).max(CATEGORY_NAME_MAX).optional(),
  slug: z.string().trim().max(CATEGORY_SLUG_MAX).optional(),
  description: z.string().trim().max(CATEGORY_DESCRIPTION_MAX).optional().nullable(),
  is_active: z.boolean().optional(),
});

export const MAX_BULK_RECIPIENTS = 5000;

export const BulkNotificationSchema = z.object({
  userIds: z.array(z.string().uuid("Invalid user ID")).max(MAX_BULK_RECIPIENTS, `Send to at most ${MAX_BULK_RECIPIENTS.toLocaleString("en-US")} people at a time, or choose an audience`).optional(),
  target: z.enum(["all", "students"]).optional(),
  title: z.string().trim().min(1, "Title is required").max(200),
  content: z.string().trim().min(1, "Content is required").max(2000, "Content must be 2000 characters or fewer"),
  type: z
    .enum([
      "SYSTEM",
      "CIRCULATION",
      "RESERVATION",
      "OVERDUE",
      "ACCOUNT",
      "DUE_SOON",
      "RESERVATION_EXPIRED",
    ])
    .optional(),
  priority: z.enum(["low", "medium", "high"]).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
}).refine(data => (data.userIds && data.userIds.length > 0) || Boolean(data.target), {
  message: "Either userIds or target must be provided",
  path: ["userIds"],
});

export const ReservationCreateSchema = z.object({
  bookId: z
    .string()
    .min(1, "bookId is required")
    .uuid("bookId must be a valid UUID"),
  userId: z.string().uuid("userId must be a valid UUID").optional(),
});

export const bookConditionSchema = z
  .object({
    condition: z.enum(BOOK_CONDITIONS.map(({ value }) => value)),
    remarks: z.string().trim().max(MAX_CONDITION_REMARKS, `Remarks must be ${MAX_CONDITION_REMARKS} characters or fewer.`).optional().nullable(),
  })
  .refine((value) => !needsConditionRemarks(value), {
    path: ["remarks"],
    message: "Describe the condition when you choose Other.",
  });
