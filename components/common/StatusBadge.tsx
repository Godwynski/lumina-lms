import { cn } from "@/lib/utils";

const TONES: Record<string, string> = {
  ACTIVE: "status-success",
  RETURNED: "status-success",
  PENDING: "status-warning",
  SUSPENDED: "status-danger",
  OVERDUE: "status-danger",
};

/** The status of an account, a library card or, with `borrow`, a borrowing record, where ACTIVE means the book is still out. */
export function StatusBadge({ status, borrow = false }: { status: string; borrow?: boolean }) {
  const key = status.toUpperCase();
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[0.6875rem] font-bold uppercase leading-none tracking-wider",
        borrow && key === "ACTIVE" ? "status-warning" : TONES[key] ?? "status-neutral"
      )}
    >
      {status.charAt(0).toUpperCase() + status.slice(1).toLowerCase()}
    </span>
  );
}
