export interface PolicyValidation {
  type: "number" | "json" | "time";
  min?: number;
  max?: number;
  step?: number;
}

export interface PolicyConfig {
  value: string;
  label: string;
  description: string;
  example: string;
  category: string;
  icon: string;
  validation?: PolicyValidation;
}

// 8 Core Policy Variables with defaults, categorized and enriched for the UI
export const DEFAULT_POLICIES: Record<string, PolicyConfig> = {
  borrow_period_days: {
    value: "5",
    label: "Borrowing Duration (Fiction)",
    description: "Days a fiction title can be kept before it is marked overdue. Set by the school and cannot be changed here.",
    example: "Example: borrowed Monday, due Saturday.",
    category: "circulation",
    icon: "Calendar",
    validation: { min: 5, max: 5, type: "number" }
  },
  nonfiction_borrow_period_days: {
    value: "3",
    label: "Borrowing Duration (Non-fiction)",
    description: "Days a non-fiction title can be kept before it is marked overdue. Set by the school and cannot be changed here.",
    example: "Example: borrowed Monday, due Thursday.",
    category: "circulation",
    icon: "Calendar",
    validation: { min: 3, max: 3, type: "number" }
  },
  max_borrow_limit: { 
    value: "2", 
    label: "Maximum Books Allowed",
    description: "The maximum number of physical books a student can have borrowed at the same time. Set by the school and cannot be changed here.",
    example: "Example: 2 books.",
    category: "circulation",
    icon: "BookCopy",
    validation: { min: 2, max: 2, type: "number" }
  },
  overdue_fine_per_day: {
    value: "5",
    label: "Daily Overdue Fine",
    description: "A fixed penalty of 5 PHP for each calendar day a borrowed book is overdue. The rate is set by the school and cannot be changed here.",
    example: "Example: 5 PHP per day, so 3 days late = 15 PHP.",
    category: "circulation",
    icon: "Clock",
    validation: { min: 5, max: 5, type: "number" }
  },
  hold_expiry_days: { 
    value: "3",
    label: "Pickup Hold Window",
    description: "How many days a reserved book stays on the pickup shelf before the reservation is automatically cancelled and offered to the next student.",
    example: "Example: 3 days.",
    category: "reservations",
    icon: "Clock",
    validation: { min: 1, max: 14, type: "number" }
  },
  max_reservations_per_student: { 
    value: "3",
    label: "Maximum Active Holds",
    description: "The maximum number of book hold requests a student can place at the same time.",
    example: "Example: 3 books.",
    category: "reservations",
    icon: "Ticket",
    validation: { min: 1, max: 10, type: "number" }
  },
  student_faq_list: { 
    value: JSON.stringify([
      { question: "How do I borrow a book?", answer: "Open the catalog, find a title, then present your digital library card QR at the circulation desk to borrow it." },
      { question: "What if the catalog says available but I cannot find it?", answer: "Tell the circulation desk or a librarian so they can verify the shelf." },
      { question: "Can I use the card on my phone only?", answer: "Yes. The QR on your digital card is valid. You can also export a copy from the My Card page if needed." },
      { question: "Where can I see my current borrows?", answer: "Use My Borrowing from the dashboard quick actions to review active and past borrowing records." }
    ]),
    label: "Help Center (FAQ)",
    description: "Helpful questions and answers shown in the student dashboard to guide them on borrowing, returns, and library cards.",
    example: "",
    category: "support",
    icon: "HelpCircle",
    validation: { type: "json" }
  },
  academic_programs: { 
    value: JSON.stringify(["BS Information Technology", "BS Computer Science", "BS Information Systems", "Associate in Computer Technology", "BS Business Administration", "BS Hospitality Management"]), 
    label: "Degree Programs & Courses",
    description: "The official college degree programs and courses available for students to select during enrollment and profile setup.",
    example: "Example: BS Information Technology.",
    category: "identity",
    icon: "User",
    validation: { type: "json" }
  },
  due_soon_reminder_days: {
    value: "1",
    label: "Due Date Reminder Timing",
    description: "How many days before the due date the system will email a friendly reminder to the student.",
    example: "Example: 1 day before.",
    category: "broadcasts",
    icon: "Megaphone",
    validation: { min: 1, max: 7, type: "number" }
  },
  library_closing_time: {
    value: "17:00",
    label: "Library Closing Time",
    description: "Daily closing time (Asia/Manila) used to automatically close forgotten attendance check-outs.",
    example: "Example: 5:00 PM.",
    category: "circulation",
    icon: "Clock",
    validation: { type: "time" }
  }
};

export const DEFAULT_STUDENT_FAQS = JSON.parse(DEFAULT_POLICIES.student_faq_list.value) as { question: string; answer: string }[];

// Same limits as the Policies screen (IdentityListManager, SupportFAQManager).
export const MAX_PROGRAMS = 100;
export const MAX_PROGRAM_LENGTH = 60;
export const MAX_FAQS = 50;
export const MAX_FAQ_QUESTION_LENGTH = 120;
export const MAX_FAQ_ANSWER_LENGTH = 600;

const isText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;

/** The program list: 1 to 100 different names, each up to 60 characters. */
export function isValidProgramList(value: unknown): value is string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_PROGRAMS) return false;
  if (!value.every((name) => isText(name, MAX_PROGRAM_LENGTH))) return false;
  return new Set(value.map((name: string) => name.trim().toLowerCase())).size === value.length;
}

/** The FAQ: up to 50 question and answer pairs (questions up to 120 characters, answers up to 600). */
export function isValidFaqList(value: unknown): value is { question: string; answer: string }[] {
  return Array.isArray(value) && value.length <= MAX_FAQS && value.every((item) =>
    typeof item === "object" && item !== null && !Array.isArray(item) &&
    isText((item as Record<string, unknown>).question, MAX_FAQ_QUESTION_LENGTH) &&
    isText((item as Record<string, unknown>).answer, MAX_FAQ_ANSWER_LENGTH));
}

const JSON_SHAPES: Record<string, (value: unknown) => boolean> = {
  academic_programs: isValidProgramList,
  student_faq_list: isValidFaqList,
};

// Used by the policy-settings route. Exported so test/db-real.test.ts can check
// that every accepted value still works in the real checkout SQL.
export function isValidPolicyValue(key: string, value: string) {
  const config = DEFAULT_POLICIES[key];
  if (!config) return false;

  const { validation } = config;
  if (!validation) return value.trim().length > 0;

  if (validation.type === "number") {
    // The SQL casts these with ::INTEGER, so "1.5" would break checkout.
    if (!/^\d+$/.test(value.trim())) return false;
    const parsed = Number(value);
    if (validation.min !== undefined && parsed < validation.min) return false;
    if (validation.max !== undefined && parsed > validation.max) return false;
    return true;
  }

  if (validation.type === "time") {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
  }

  if (validation.type === "json") {
    // The screens that read these settings expect a particular shape; any other JSON would break them.
    try {
      const parsed: unknown = JSON.parse(value);
      return JSON_SHAPES[key]?.(parsed) ?? true;
    } catch {
      return false;
    }
  }

  return value.trim().length > 0;
}
