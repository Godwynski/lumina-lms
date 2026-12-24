import { exportBorrowingHistory } from "@/lib/actions/history";
import { describeBookCondition } from "@/lib/book-condition";
import { formatDisplayDate } from "@/lib/utils";
import { isOverdue } from "./history-columns";

type ExportFilters = Parameters<typeof exportBorrowingHistory>[0];

/** Downloads the records matching the filters as an Excel file and returns how many there were. */
export async function exportHistoryToExcel(filters: ExportFilters, title: string, fileName: string) {
  const res = await exportBorrowingHistory(filters);
  if (!res.success) throw new Error(res.error || "Failed to export records");
  if (!res.data.records.length) return 0;

  const condition = (code?: string | null, remarks?: string | null) => describeBookCondition(code, remarks) || "Not recorded";
  const rows = res.data.records.map((record) => {
    const fine = Number(record.fine_amount ?? 0);
    const resolution = fine <= 0 ? "None" : !record.fine_settled_at ? "Receivable" : record.fine_resolution === "CONDONED" ? "Condoned" : "Paid";
    return {
      "Book Title": record.books?.title || "Unknown Title",
      Author: record.books?.author || "—",
      "Copy QR": record.copy_qr || "—",
      Borrowed: formatDisplayDate(record.borrowed_at),
      "Due Date": formatDisplayDate(record.due_date),
      Returned: record.returned_at ? formatDisplayDate(record.returned_at) : "Not returned",
      Status: isOverdue(record) ? "OVERDUE" : record.status,
      "Fine Amount (PHP)": fine.toFixed(2),
      "Fine Resolution": resolution,
      Remarks: record.fine_remarks || "—",
      "Condition at Borrow": condition(record.borrow_condition, record.borrow_condition_remarks),
      "Condition at Return": record.returned_at ? condition(record.return_condition, record.return_condition_remarks) : "—",
      "Settled Date": record.fine_settled_at ? formatDisplayDate(record.fine_settled_at) : "—",
    };
  });

  const XLSX = await import("xlsx");
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), title);
  XLSX.writeFile(workbook, fileName);
  return rows.length;
}
