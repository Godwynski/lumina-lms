/** Audit log filters as they appear in the URL and in API requests. Empty means "any". */
export const AUDIT_FILTER_KEYS = [
  "query", "entityType", "actionType", "startDate", "endDate", "bookId", "studentId", "copyId", "userId",
] as const;
export type AuditFilters = Record<(typeof AUDIT_FILTER_KEYS)[number], string>;
export type AuditSort = "newest" | "oldest";

export function readAuditFilters(params: { get: (key: string) => string | null }): AuditFilters {
  const filters = Object.fromEntries(AUDIT_FILTER_KEYS.map((key) => [key, params.get(key) ?? ""])) as AuditFilters;
  if (filters.entityType === "all") filters.entityType = "";
  if (filters.actionType === "all") filters.actionType = "";
  return filters;
}

/** Request parameters for the filters that are set. */
export const auditFilterParams = (filters: AuditFilters) =>
  Object.fromEntries(Object.entries(filters).filter(([, value]) => value));

interface FilterOption {
  value: string;
  label: string;
  description: string;
}

export const ENTITY_GROUPS: { name: string; items: FilterOption[] }[] = [
  {
    name: "Catalog & Inventory",
    items: [
      { value: "book", label: "Books", description: "Titles, authors, ISBNs, and catalog data" },
      { value: "book_copy", label: "Book Copies", description: "Physical barcodes and copy accessions" },
      { value: "category", label: "Categories", description: "Dewey Decimal classifications and genres" },
    ],
  },
  {
    name: "Circulation & Patrons",
    items: [
      { value: "borrowing_record", label: "Borrowing Records", description: "Front-desk borrows and return logs" },
      { value: "reservation", label: "Reservations", description: "Hold requests, queue positions, and expirations" },
      { value: "attendance", label: "Attendance", description: "Check-ins, check-outs, and corrections" },
      { value: "library_card", label: "Library Cards", description: "Digital patron cards and status updates" },
      { value: "profile", label: "User Profiles", description: "Patron & staff accounts, roles, and status" },
    ],
  },
  {
    name: "Administration & System",
    items: [
      { value: "policy", label: "System Configuration", description: "Circulation limits and borrowing duration rules" },
      { value: "system", label: "System Operations", description: "Semestral resets, maintenance & transfers" },
    ],
  },
];

export const ACTION_OPTIONS: FilterOption[] = [
  { value: "create", label: "Create / Acquisition", description: "New books, copies, or categories added" },
  { value: "update", label: "Update / Edit", description: "Modifications to records or policies" },
  { value: "archive", label: "Archive / Deactivate", description: "Soft deletes, archives, or deactivations" },
  { value: "checkout", label: "Circulation Borrow", description: "Front-desk books borrowed by patrons" },
  { value: "return", label: "Book Return", description: "Books returned and reshelved" },
  { value: "issuance", label: "Card Issuance", description: "Digital library cards generated or activated" },
  { value: "export", label: "Exports", description: "Reports and files downloaded" },
  { value: "login", label: "Auth & Identity", description: "Sign-ins, sign-outs, onboarding, and role updates" },
];

const labelOf = (options: FilterOption[], value: string) =>
  options.find((option) => option.value === value)?.label ?? value.replaceAll("_", " ");

/** Typed and picked filters in words, in display order. Books, people and copies are shown by their own chips. */
export const describeAuditFilters = ({ query, entityType, actionType, startDate, endDate }: AuditFilters) => [
  { key: "query", name: "Search", value: query },
  { key: "entityType", name: "Entity", value: entityType && labelOf(ENTITY_GROUPS.flatMap((group) => group.items), entityType) },
  { key: "actionType", name: "Action", value: actionType && labelOf(ACTION_OPTIONS, actionType) },
  { key: "startDate", name: "From", value: startDate },
  { key: "endDate", name: "To", value: endDate },
].filter(({ value }) => value);
