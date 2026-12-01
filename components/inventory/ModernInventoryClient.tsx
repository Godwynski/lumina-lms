"use client";

import Link from "next/link";
import { useTransition, useState, useEffect, useCallback, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Plus, 
  X, 
  ArrowUpDown, 
  SlidersHorizontal,
  Upload, 
  Download, 
  Loader2, 
  Play, 
  CheckCircle2, 
  FileSpreadsheet, 
  FileCode,
  Image as ImageIcon,
  Settings,
  Eye
} from "lucide-react";
import { usePreferences } from "@/components/providers/PreferencesProvider";
import { ViewModeToggle, replaceViewModeInUrl, resolveViewMode } from "@/components/common/ViewModeToggle";
import { OverflowActionsMenu } from "@/components/common/OverflowActionsMenu";
import { ToolbarSearchField } from "@/components/common/ToolbarSearchField";
import {
  buildImportTemplateWorkbook,
  filterValidImportBooks,
  parseImportRows,
  parseImportSheet,
  type ParsedBook,
} from "@/lib/catalog-import";
import { parseRegisterWorkbook, type RegisterParse } from "@/lib/register-import";
import { RegisterImport } from "./RegisterImport";
import { PrintLabelsByAccession } from "./PrintLabelsByAccession";
export type { ParsedBook };

export const AVAILABLE_BOOK_COLUMNS = [
  { id: "title", label: "Title", desc: "The title of the book" },
  { id: "author", label: "Author", desc: "The author(s) of the book" },
  { id: "isbn", label: "ISBN", desc: "Standard book numbering (ISBN-10 or 13)" },
  { id: "dewey_decimal", label: "Call Number", desc: "Dewey Decimal call number" },
  { id: "author_number", label: "Author Number", desc: "Author number printed after the call number" },
  { id: "edition", label: "Edition", desc: "Edition or volume" },
  { id: "publisher", label: "Publisher", desc: "The publisher of the book" },
  { id: "category", label: "Category", desc: "The primary subject category name" },
  { id: "published_year", label: "Published Year", desc: "The year the book was published" },
  { id: "copyright_text", label: "Copyright", desc: "Copyright when it is not a single year" },
  { id: "location", label: "Location", desc: "Physical shelving room or library code" },
  { id: "section", label: "Section", desc: "Physical shelving cabinet or section code" },
  { id: "tags", label: "Tags", desc: "Tags/subjects linked to the book" },
  { id: "status", label: "Status", desc: "Active or Archived catalog status" },
  { id: "total_copies", label: "Total Copies", desc: "Number of physical copies owned" },
  { id: "available_copies", label: "Available Copies", desc: "Copies on the shelf right now" },
  { id: "description", label: "Description", desc: "Book synopsis or descriptive summary" },
  { id: "cover_url", label: "Cover URL", desc: "Full path to the stored cover image" }
];

export interface ExportBook {
  id: string;
  title: string;
  author: string;
  isbn: string | null;
  dewey_decimal: string | null;
  description: string | null;
  published_year: number | null;
  cover_url: string | null;
  tags: string[] | null;
  location: string | null;
  section: string | null;
  edition?: string | null;
  publisher?: string | null;
  author_number?: string | null;
  copyright_text?: string | null;
  is_active: boolean;
  created_at: string;
  total_copies?: number | null;
  available_copies?: number | null;
  categories: { name: string } | Array<{ name: string }> | null;
}
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CompactPagination } from "@/components/ui/compact-pagination";
import { InventoryGrid } from "./InventoryGrid";
import { InventoryTable } from "./InventoryTable";
import { BOOK_SORT_OPTIONS, bookColumnSort, normalizeBookSort, parseBookSort } from "@/lib/catalog-sort";
import { InventoryReportPreview } from "./InventoryReportPreview";
import { Book, Category, Reservation } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  Sheet,
  SheetContent,
  SheetTrigger,
  SheetClose,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { toCsv } from "@/lib/csv";
import { 
  getBooksForExport, 
  getCopyRecordsForExport,
  batchImportBooks
} from "@/lib/actions/catalog";
import { useBatchTask } from "@/components/providers/BatchTaskProvider";

interface ModernInventoryClientProps {
  books: Book[];
  totalItems: number;
  categories: Category[];
  sections?: string[];
  canManage?: boolean;
  isStudentView?: boolean;
  reservations?: Reservation[];
}

export function ModernInventoryClient({ 
  books, 
  totalItems, 
  categories, 
  sections = [],
  canManage = true,
  isStudentView = false,
  reservations = []
}: ModernInventoryClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const { preferences, updatePreferences } = usePreferences();

  // Derived values from URL
  const urlQuery = searchParams.get("q") || "";
  // An explicit Sort choice wins; otherwise searches show "Best match" first.
  const hasQuery = urlQuery.trim().length > 0;
  const explicitSort = parseBookSort(searchParams.get("sort"), hasQuery);
  const sortBy = normalizeBookSort(explicitSort ?? (hasQuery ? "relevance" : "newest"));
  const sortOptions = BOOK_SORT_OPTIONS.filter(({ value }) => value !== "relevance" || hasQuery);
  const status = (searchParams.get("status")?.toUpperCase() as "ACTIVE" | "ARCHIVED" | "ALL") || "ACTIVE";
  const page = parseInt(searchParams.get("page") || "1", 10);
  const categoryId = searchParams.get("categoryId") || "all";
  const section = searchParams.get("section") || "";
  const shelf = searchParams.get("shelf") || "";
  const viewMode = resolveViewMode(searchParams.get("view"), preferences.inventoryView);

  const [searchQuery, setSearchQuery] = useState(urlQuery);
  // Queries this component pushed that the URL hasn't caught up with yet.
  const pendingQueries = useRef<string[]>([]);
  const searchDebounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pageSize = 12;

  // Batch Operations States
  const [activeTab, setActiveTab] = useState<"import" | "isbn" | "export">("import");
  const [isBatchOpen, setIsBatchOpen] = useState(false);
  
  // Import File States
  const [importFile, setImportFile] = useState<File | null>(null);
  const [parsedBooks, setParsedBooks] = useState<ParsedBook[]>([]);
  const [acquisitionErrors, setAcquisitionErrors] = useState<string[]>([]);
  const [register, setRegister] = useState<RegisterParse | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const parseIdRef = useRef(0);
  const [isImporting, setIsImporting] = useState(false);
  const [addCopiesToDuplicates, setAddCopiesToDuplicates] = useState(false);
  const [importResults, setImportResults] = useState<{
    imported: number;
    copiesAdded: number;
    duplicates: number;
    logs: string[];
  } | null>(null);

  // ISBN Fallback States
  const [isbnInput, setIsbnInput] = useState("");
  const { isISBNProcessing, isbnProgress, isbnLogs, startISBNLookup, refreshJobs } = useBatchTask();

  // Export & Report Preview States
  const [selectedExportColumns, setSelectedExportColumns] = useState<string[]>(
    AVAILABLE_BOOK_COLUMNS.map(c => c.id)
  );
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [isExportingCSV, setIsExportingCSV] = useState(false);
  const [isExportingCopyRecords, setIsExportingCopyRecords] = useState(false);
  const [isExportingJSON, setIsExportingJSON] = useState(false);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [isLoadingReport, setIsLoadingReport] = useState(false);
  const [isReportPreviewOpen, setIsReportPreviewOpen] = useState(false);
  const [reportPreviewRows, setReportPreviewRows] = useState<Record<string, string | number>[]>([]);

  // Handle spreadsheet or JSON file selection and parsing on the client
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // A new selection always discards rows from the previous file, and any
    // parse still running for an older file is ignored when it finishes.
    const parseId = ++parseIdRef.current;
    setImportFile(file);
    setParsedBooks([]);
    setAcquisitionErrors([]);
    setRegister(null);
    setIsParsing(true);
    setImportResults(null);

    const failParse = (message: string) => {
      toast.error(message);
      setParsedBooks([]);
      setImportFile(null);
      setIsParsing(false);
    };

    const fileType = file.name.split(".").pop()?.toLowerCase();
    const reader = new FileReader();

    reader.onerror = () => {
      if (parseId !== parseIdRef.current) return;
      failParse("Could not read the selected file.");
    };

    reader.onload = async (event) => {
      if (parseId !== parseIdRef.current) return;
      try {
        let normalized: ParsedBook[];
        
        if (fileType === "json") {
          const text = event.target?.result as string;
          const parsed = JSON.parse(text);
          normalized = parseImportRows(Array.isArray(parsed) ? parsed : [parsed]);
        } else if (fileType === "csv" || fileType === "xlsx" || fileType === "xls") {
          const XLSX = await import("xlsx");
          if (parseId !== parseIdRef.current) return;
          const data = new Uint8Array(event.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, {
            type: "array",
            cellDates: true,
            ...(fileType === "csv" ? { raw: true, codepage: 65001 } : {}),
          });
          const foundRegister = parseRegisterWorkbook(XLSX, workbook);
          if (foundRegister) {
            if (foundRegister.totalRows === 0) failParse("The register has no rows below its headings.");
            else {
              setRegister(foundRegister);
              setIsParsing(false);
            }
            return;
          }
          const sheetName = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[sheetName];
          normalized = worksheet ? parseImportSheet(XLSX, worksheet) : [];
        } else {
          failParse("Unsupported file format.");
          return;
        }

        if (normalized.length === 0) {
          failParse("The file appears to be empty.");
          return;
        }

        const errors = normalized.flatMap(row =>
          row.acquisitionError ? [`Row ${row.rowNumber}: ${row.acquisitionError}`] : []
        );
        const validBooks = filterValidImportBooks(normalized);
        if (validBooks.length === 0 && errors.length === 0) {
          failParse("No rows with both a title and an author were found.");
          return;
        }
        setAcquisitionErrors(errors);
        setParsedBooks(validBooks);
        setIsParsing(false);
        if (validBooks.length > 0) toast.success(`Successfully parsed ${validBooks.length} valid book records.`);
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
        failParse(`Error reading file: ${errMsg}`);
      }
    };
    
    if (fileType === "json") {
      reader.readAsText(file);
    } else {
      reader.readAsArrayBuffer(file);
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      const XLSX = await import("xlsx");
      const workbook = buildImportTemplateWorkbook(XLSX);
      XLSX.writeFile(workbook, "lumina_import_template.xlsx");
      toast.success("Import template downloaded!");
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(`Template download failed: ${errMsg}`);
    }
  };

  // Run the batch import server action
  const handleStartImport = async () => {
    if (parsedBooks.length === 0 || isParsing || !importFile) return;
    setIsImporting(true);
    try {
      const res = await batchImportBooks(parsedBooks, { addCopiesToDuplicates });
      if (res.success) {
        setImportResults({
          imported: res.imported,
          copiesAdded: res.copiesAdded,
          duplicates: res.duplicates,
          logs: res.logs || []
        });
        toast.success(`Import complete! Created ${res.imported} books, added ${res.copiesAdded} copies.`);
        const enrichmentJobId = "enrichmentJobId" in res && typeof res.enrichmentJobId === "string" ? res.enrichmentJobId : undefined;
        await refreshJobs(enrichmentJobId);
        startTransition(() => {
          router.refresh();
        });
      } else {
        toast.error("Batch import failed.");
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(`Import failed: ${errMsg}`);
    } finally {
      setIsImporting(false);
    }
  };

  // Queue a durable ISBN import using the global provider
  const handleStartISBNLookup = () => {
    const rawList = isbnInput
      .split(/[\n,]/)
      .map(isbn => isbn.trim().replace(/[- ]/g, ''))
      .filter(isbn => isbn.length > 0);

    if (rawList.length === 0) {
      toast.error("Please enter at least one valid ISBN.");
      return;
    }

    if (rawList.length > 500) {
      toast.error("Enter at most 500 ISBN entries per import. Split larger lists into separate imports.");
      return;
    }
    void startISBNLookup(rawList);
  };

  // Helper to map dynamic book columns
  const getMappedExportRows = (data: ExportBook[]) => {
    return data.map(b => {
      const row: Record<string, string | number> = {};
      if (selectedExportColumns.includes("title")) row['Title'] = b.title;
      if (selectedExportColumns.includes("author")) row['Author'] = b.author;
      if (selectedExportColumns.includes("isbn")) row['ISBN'] = b.isbn || '';
      if (selectedExportColumns.includes("dewey_decimal")) row['Call Number'] = b.dewey_decimal || '';
      if (selectedExportColumns.includes("author_number")) row['Author Number'] = b.author_number || '';
      if (selectedExportColumns.includes("edition")) row['Edition'] = b.edition || '';
      if (selectedExportColumns.includes("publisher")) row['Publisher'] = b.publisher || '';
      if (selectedExportColumns.includes("category")) {
        row['Category'] = Array.isArray(b.categories) 
          ? b.categories.map((c) => c?.name).filter(Boolean).join(', ') 
          : b.categories?.name || 'Uncategorized';
      }
      if (selectedExportColumns.includes("published_year")) row['Published Year'] = b.published_year || '';
      if (selectedExportColumns.includes("copyright_text")) row['Copyright'] = b.copyright_text || '';
      if (selectedExportColumns.includes("location")) row['Location'] = b.location || '';
      if (selectedExportColumns.includes("section")) row['Section'] = b.section || '';
      if (selectedExportColumns.includes("tags")) row['Tags'] = Array.isArray(b.tags) ? b.tags.join(', ') : '';
      if (selectedExportColumns.includes("status")) row['Status'] = b.is_active ? 'Active' : 'Archived';
      if (selectedExportColumns.includes("total_copies")) row['Total Copies'] = b.total_copies ?? 0;
      if (selectedExportColumns.includes("available_copies")) row['Available Copies'] = b.available_copies ?? 0;
      if (selectedExportColumns.includes("description")) row['Description'] = b.description || '';
      if (selectedExportColumns.includes("cover_url")) row['Cover URL'] = b.cover_url || '';
      return row;
    });
  };

  const getExportFilters = useCallback(
    () => ({
      query: urlQuery,
      categoryId,
      status,
      ...(section ? { section } : {}),
      ...(shelf ? { location: shelf } : {}),
      sort: sortBy,
    }),
    [urlQuery, categoryId, status, section, shelf, sortBy]
  );

  const selectedColumnHeaders = AVAILABLE_BOOK_COLUMNS
    .filter((col) => selectedExportColumns.includes(col.id))
    .map((col) => col.label);

  const exportFilterSummary = [
    `Status: ${status === "ACTIVE" ? "Visible" : status === "ARCHIVED" ? "Archived" : "All"}`,
    categoryId !== "all"
      ? `Category: ${categoryId
          .split(",")
          .map((id) => categories.find((c) => c.id === id)?.name || id)
          .join(", ")}`
      : "Category: All",
    section ? `Section: ${section}` : null,
    shelf ? `Shelf: ${shelf}` : null,
    urlQuery.trim() ? `Search: "${urlQuery.trim()}"` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  // Client-side Excel Export
  const handleExportExcel = async () => {
    setIsExportingExcel(true);
    try {
      const data = await getBooksForExport(getExportFilters());
      const rows = getMappedExportRows(data);
      const XLSX = await import("xlsx");

      const worksheet = XLSX.utils.json_to_sheet(rows);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Lumina Catalog');
      
      // Auto-fit columns
      const maxLen = rows.reduce((acc, row) => {
        Object.keys(row).forEach((key, i) => {
          const val = String(row[key as keyof typeof row] || '');
          acc[i] = Math.max(acc[i] || 0, val.length, key.length);
        });
        return acc;
      }, [] as number[]);
      worksheet['!cols'] = maxLen.map((len: number) => ({ wch: Math.min(len + 2, 50) }));

      XLSX.writeFile(workbook, 'lumina_catalog_export.xlsx');
      toast.success("Catalog exported to Excel successfully!");
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(`Excel export failed: ${errMsg}`);
    } finally {
      setIsExportingExcel(false);
    }
  };

  // Client-side CSV Export
  const handleExportCSV = async () => {
    setIsExportingCSV(true);
    try {
      const data = await getBooksForExport(getExportFilters());
      const rows = getMappedExportRows(data);
      const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
      const csvContent = toCsv(headers, rows.map((row) => headers.map((h) => row[h])));
      
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", "lumina_catalog_export.csv");
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      
      toast.success("Catalog exported to CSV successfully!");
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(`CSV export failed: ${errMsg}`);
    } finally {
      setIsExportingCSV(false);
    }
  };

  const handleExportCopyRecords = async () => {
    setIsExportingCopyRecords(true);
    try {
      const csv = await getCopyRecordsForExport();
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "lumina_copy_records.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      toast.success("Copy records exported to CSV.");
    } catch {
      toast.error("Copy Records CSV export failed.");
    } finally {
      setIsExportingCopyRecords(false);
    }
  };

  // Client-side JSON Export
  const handleExportJSON = async () => {
    setIsExportingJSON(true);
    try {
      const data = await getBooksForExport(getExportFilters()) as ExportBook[];
      const rows = data.map((b) => {
        const row: Record<string, string | number | string[] | null> = {};
        if (selectedExportColumns.includes("title")) row.title = b.title;
        if (selectedExportColumns.includes("author")) row.author = b.author;
        if (selectedExportColumns.includes("isbn")) row.isbn = b.isbn || '';
        if (selectedExportColumns.includes("dewey_decimal")) row.dewey_decimal = b.dewey_decimal || '';
        if (selectedExportColumns.includes("category")) {
          row.category = Array.isArray(b.categories) 
            ? b.categories.map((c) => c?.name).filter(Boolean).join(', ') 
            : b.categories?.name || 'Uncategorized';
        }
        if (selectedExportColumns.includes("published_year")) row.published_year = b.published_year || null;
        for (const field of ["author_number", "edition", "publisher", "copyright_text"] as const) {
          if (selectedExportColumns.includes(field)) row[field] = b[field] || '';
        }
        if (selectedExportColumns.includes("location")) row.location = b.location || '';
        if (selectedExportColumns.includes("section")) row.section = b.section || '';
        if (selectedExportColumns.includes("tags")) row.tags = b.tags || [];
        if (selectedExportColumns.includes("status")) row.status = b.is_active ? 'Active' : 'Archived';
        if (selectedExportColumns.includes("description")) row.description = b.description || '';
        if (selectedExportColumns.includes("cover_url")) row.cover_url = b.cover_url || '';
        return row;
      });

      const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", "lumina_catalog_export.json");
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      toast.success("Catalog exported to JSON successfully!");
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(`JSON export failed: ${errMsg}`);
    } finally {
      setIsExportingJSON(false);
    }
  };

  // On-screen report preview using the exact export columns + active filters
  const handleViewReport = async () => {
    setIsLoadingReport(true);
    try {
      const data = await getBooksForExport(getExportFilters());
      const rows = getMappedExportRows(data);
      setReportPreviewRows(rows);
      setIsReportPreviewOpen(true);
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(`Failed to load report preview: ${errMsg}`);
    } finally {
      setIsLoadingReport(false);
    }
  };

  // Cover ZIP streaming API trigger
  const handleExportCoversZip = async () => {
    setIsExportingZip(true);
    try {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/api/catalog/export/covers";
      toast.success("Generating ZIP archive... Your download will begin shortly!");
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      toast.error(`ZIP export failed: ${errMsg}`);
    } finally {
      setTimeout(() => setIsExportingZip(false), 2000);
    }
  };

  // The input owns its value. Only adopt the URL's query when it changed from
  // outside (back button, link); our own debounced pushes are ignored so a
  // late-landing URL never overwrites what the user is still typing.
  useEffect(() => {
    const i = pendingQueries.current.lastIndexOf(urlQuery);
    if (i !== -1) {
      pendingQueries.current = pendingQueries.current.slice(i + 1);
      return;
    }
    pendingQueries.current = [];
    setSearchQuery(urlQuery);
  }, [urlQuery]);

  // Realtime subscription to refresh data
  useEffect(() => {
    const supabase = createClient();
    const channelName = `inventory-realtime-${Math.random().toString(36).slice(2, 7)}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes', 
        { event: '*', schema: 'public', table: 'books' }, 
        () => {
          startTransition(() => {
            router.refresh();
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'book_copies' },
        () => {
          startTransition(() => {
            router.refresh();
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'borrowing_records' },
        () => {
          startTransition(() => {
            router.refresh();
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reservations' },
        () => {
          startTransition(() => {
            router.refresh();
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'categories' },
        () => {
          startTransition(() => {
            router.refresh();
          });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [router, startTransition]);

  // Centralized navigation helper
  const updateParams = useCallback((updates: Record<string, string | number | null>) => {
    const params = new URLSearchParams(searchParams.toString());
    
    Object.entries(updates).forEach(([key, value]) => {
      if (
        value === null ||
        value === "all" ||
        (key === "page" && value === 1) ||
        (key === "status" && value === "ACTIVE") ||
        (key === "view" && value === "cards")
      ) {
        params.delete(key);
      } else {
        params.set(key, value.toString());
      }
    });

    // Reset page on filter change unless explicitly setting page or toggling view
    if (!updates.page && Object.keys(updates).some((k) => k !== "view")) {
      params.delete("page");
    }

    startTransition(() => {
      router.replace(`?${params.toString()}`, { scroll: false });
    });
  }, [router, searchParams, startTransition]);

  const selectedCategoryIds = categoryId === "all" ? [] : categoryId.split(",").filter(Boolean);
  const handleCategoryToggle = (id: string) => {
    let newSelected: string[];
    if (selectedCategoryIds.includes(id)) {
      newSelected = selectedCategoryIds.filter((cid) => cid !== id);
    } else {
      newSelected = [...selectedCategoryIds, id];
    }
    const val = newSelected.join(",");
    updateParams({ categoryId: val || "all" });
  };
  const setCategoryId = (id: string) => updateParams({ categoryId: id });
  const setStatus = (s: typeof status) => updateParams({ status: s });
  const setPage = (p: number) => updateParams({ page: p });
  const setViewMode = (nextView: "cards" | "table") => {
    if (nextView === viewMode) return;
    replaceViewModeInUrl(nextView);
    void updatePreferences({ inventoryView: nextView });
  };
  const pushQuery = useCallback((raw: string, sort?: string) => {
    clearTimeout(searchDebounce.current);
    const q = raw.trim();
    if (q !== urlQuery) pendingQueries.current.push(q);
    updateParams({ q: q || null, ...(sort ? { sort } : {}) });
  }, [urlQuery, updateParams]);
  const setSortBy = (sort: string) => pushQuery(searchQuery, sort);
  const handleSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    pushQuery(searchQuery);
  };
  const clearSearch = () => {
    setSearchQuery("");
    pushQuery("");
  };

  // Debounce search input for realtime as-you-type search
  useEffect(() => {
    const q = searchQuery.trim();
    if (q === urlQuery.trim() || q === pendingQueries.current.at(-1)) return;
    const timer = setTimeout(() => pushQuery(searchQuery), 300);
    searchDebounce.current = timer;
    return () => clearTimeout(timer);
  }, [searchQuery, urlQuery, pushQuery]);

  // Results belong to the typed query only once the debounce and navigation finish.
  const isSearchSettled = !isPending && searchQuery.trim() === urlQuery.trim();


  const activeFilterCount = (status !== "ACTIVE" ? 1 : 0) + (categoryId !== "all" ? 1 : 0) + (section ? 1 : 0) + (shelf ? 1 : 0) + (explicitSort ? 1 : 0);
  const hasActiveFilters = Boolean(urlQuery.trim() || activeFilterCount > 0);
  const clearAllFilters = useCallback(() => {
    setSearchQuery("");
    pendingQueries.current = [];
    updateParams({ q: null, categoryId: null, section: null, shelf: null, status: null, sort: null });
  }, [updateParams]);

  return (
    <div className="relative space-y-6 overflow-x-clip">
      <div className={cn("space-y-4", isReportPreviewOpen && "print:hidden")}>
      <div className="app-toolbar sticky top-14 z-30 bg-background/95 backdrop-blur-xl md:top-16">
        <div className="app-toolbar-row w-full">
          {/* Row 1 on mobile: Search + Primary Add CTA */}
          <div className="flex min-w-0 basis-full items-center gap-2 lg:flex-1 lg:basis-52">
            <form onSubmit={handleSearch} className="app-toolbar-search">
              <ToolbarSearchField
                label="Search inventory"
                placeholder="Search books"
                value={searchQuery}
                onChange={setSearchQuery}
                onClear={clearSearch}
              />
            </form>

            {canManage && (
              <Button asChild className="app-toolbar-control shrink-0 px-3.5">
                <Link href="/inventory/add" aria-label="Add Book">
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  <span>Add<span className="hidden sm:inline"> Book</span></span>
                </Link>
              </Button>
            )}
          </div>

          {/* Row 2 on mobile: Filters + View Toggle + Secondary Overflow */}
          <div className="app-toolbar-row flex-1 lg:flex-none">
          <Sheet>
            <SheetTrigger asChild>
              <Button
                variant="outline"
                aria-label={activeFilterCount > 0 ? `Filters (${activeFilterCount} active)` : "Filters"}
                className={cn(
                  "app-toolbar-control flex-1 justify-center gap-2 border-border/50 bg-background px-3.5 lg:flex-none",
                  activeFilterCount > 0 && "border-primary/30 bg-primary/5 text-primary"
                )}
              >
                <SlidersHorizontal className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-muted-foreground shrink-0" />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <Badge className="h-5 min-w-5 rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
                    {activeFilterCount}
                  </Badge>
                )}
              </Button>
            </SheetTrigger>
            <SheetContent showCloseButton={false} side="right" responsiveBottom className="w-full sm:max-w-md sm:rounded-l-2xl border-l-border/40 bg-background p-0 overflow-hidden flex flex-col">
              <div className="absolute top-0 right-0 p-3 sm:p-4 z-10">
                <SheetClose aria-label="Close filters" className="rounded-lg h-11 w-11 sm:h-8 sm:w-8 flex items-center justify-center bg-muted/40 text-muted-foreground hover:bg-muted transition-colors">
                   <X className="h-4 w-4" />
                </SheetClose>
              </div>

              <div className="p-5 sm:p-8 space-y-6 sm:space-y-8 flex-1 overflow-y-auto custom-scrollbar">
                <div className="space-y-1 pr-10">
                  <SheetTitle className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
                    Filters
                  </SheetTitle>
                  <SheetDescription className="text-xs text-muted-foreground font-medium">Refine your search results</SheetDescription>
                </div>

                <Separator className="bg-border/20" />

                <div className="space-y-6">
                  {/* Status Selection */}
                  <div className="space-y-2.5">
                    <label className="text-xs font-semibold text-muted-foreground">Availability Status</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(["ACTIVE", "ARCHIVED", "ALL"] as const).map((s) => (
                        <Button
                          key={s}
                          variant={status === s ? "default" : "outline"}
                          size="sm"
                          aria-pressed={status === s}
                          onClick={() => setStatus(s)}
                          className={cn(
                            "h-11 sm:h-9 rounded-lg text-xs font-medium transition-all",
                            status === s ? "bg-primary text-primary-foreground" : "bg-background border-border/50 hover:bg-muted/60"
                          )}
                        >
                          {s === "ACTIVE" ? "Visible" : s === "ARCHIVED" ? "Archived" : "All"}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {/* Sort Selection */}
                  <div className="space-y-2.5">
                    <label className="text-xs font-semibold text-muted-foreground">Sorting Order</label>
                    <Select value={sortBy} onValueChange={setSortBy}>
                      <SelectTrigger aria-label="Sorting order" className="app-toolbar-control min-h-11 w-full border-border/50 bg-background">
                        <div className="flex items-center gap-2">
                          <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
                          <SelectValue />
                        </div>
                      </SelectTrigger>
                      <SelectContent className="rounded-lg border-border/40">
                        {sortOptions.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>

                  {sections.length > 0 && (
                    <div className="space-y-2.5">
                      <label className="text-xs font-semibold text-muted-foreground">Section</label>
                      <Select value={section || "all"} onValueChange={(value) => updateParams({ section: value })}>
                        <SelectTrigger aria-label="Section" className="app-toolbar-control min-h-11 w-full border-border/50 bg-background"><SelectValue /></SelectTrigger>
                        <SelectContent className="rounded-lg border-border/40">
                          <SelectItem value="all">All sections</SelectItem>
                          {sections.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  <form key={shelf} className="space-y-2.5" onSubmit={(event) => {
                    event.preventDefault();
                    updateParams({ shelf: String(new FormData(event.currentTarget).get("shelf") ?? "").trim() || null });
                  }}>
                    <label htmlFor="inventory-shelf" className="text-xs font-semibold text-muted-foreground">Shelf</label>
                    <div className="flex gap-2">
                      <Input id="inventory-shelf" name="shelf" defaultValue={shelf} maxLength={80} placeholder="e.g. 12-C" className="h-11 min-w-0" />
                      <Button type="submit" variant="outline" className="h-11">Find shelf</Button>
                    </div>
                  </form>

                  {/* Categories Selection */}
                  <div className="space-y-3">
                    <label className="text-xs font-semibold text-muted-foreground">Categories</label>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant={selectedCategoryIds.length === 0 ? "default" : "outline"}
                        size="sm"
                        aria-pressed={selectedCategoryIds.length === 0}
                        onClick={() => setCategoryId("all")}
                        className={cn(
                          "h-11 sm:h-9 rounded-lg px-3.5 text-xs font-medium transition-all",
                          selectedCategoryIds.length === 0 ? "bg-primary text-primary-foreground" : "bg-background border-border/50"
                        )}
                      >
                        All Items
                      </Button>
                      {categories.map((cat) => {
                        const isSelected = selectedCategoryIds.includes(cat.id);
                        return (
                          <Button
                            key={cat.id}
                            variant={isSelected ? "default" : "outline"}
                            size="sm"
                            aria-pressed={isSelected}
                            onClick={() => handleCategoryToggle(cat.id)}
                            className={cn(
                              "h-11 sm:h-9 rounded-lg px-3.5 text-xs font-medium transition-all",
                              isSelected ? "bg-primary text-primary-foreground" : "bg-background border-border/50"
                            )}
                          >
                            {cat.name}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-4 sm:p-6 bg-muted/20 border-t border-border/20 flex gap-3">
                <Button 
                  variant="outline" 
                  className="flex-1 h-11 sm:h-10 rounded-lg text-sm font-semibold border-border/50"
                  onClick={() => {
                    // One URL update so later resets don't overwrite earlier ones.
                    updateParams({ categoryId: null, section: null, shelf: null, status: null, sort: null });
                  }}
                >
                  Reset All
                </Button>
                <SheetClose asChild>
                  <Button className="flex-1 h-11 sm:h-10 rounded-lg text-sm font-semibold">
                    Apply Filters
                  </Button>
                </SheetClose>
              </div>
            </SheetContent>
          </Sheet>

          {/* Cards / Table View Toggle */}
          <ViewModeToggle value={viewMode} onChange={setViewMode} ariaLabel="Inventory view mode" />

          {/* Add Book & Batch Operations Buttons */}
          {canManage && (
            <div className="flex items-center gap-2 shrink-0">
              <OverflowActionsMenu
                label="Inventory actions"
                className="app-toolbar-control lg:hidden"
                actions={[
                  {
                    id: "batch-operations",
                    label: "Batch Operations",
                    icon: Upload,
                    onSelect: () => setIsBatchOpen(true),
                  },
                ]}
              />
              <Dialog open={isBatchOpen} onOpenChange={setIsBatchOpen}>
                <DialogTrigger asChild>
                  <Button variant="outline" aria-label="Batch operations" className="app-toolbar-control hidden gap-2 border-border/50 bg-background px-3.5 lg:inline-flex">
                    <Upload className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>Batch Operations</span>
                  </Button>
                </DialogTrigger>
                <DialogContent className={cn("w-full sm:max-w-2xl rounded-3xl border border-border/10 bg-background/95 backdrop-blur-xl p-4 sm:p-6 shadow-2xl overflow-hidden flex flex-col max-h-[85vh] z-[9999]", isReportPreviewOpen && "print:hidden")}>
                  <DialogHeader className="pb-4">
                    <DialogTitle className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
                      <FileSpreadsheet className="h-5 w-5 text-primary" />
                      Batch Catalog Operations
                    </DialogTitle>
                    <DialogDescription className="text-xs text-muted-foreground">
                      Import spreadsheet or JSON book records, queue ISBN lookups, or export catalog data.
                    </DialogDescription>
                  </DialogHeader>
                  
                  {/* Beautiful Glassmorphic Tab Selectors */}
                  <div className="flex flex-wrap sm:flex-nowrap gap-1 p-1 rounded-xl bg-muted/20 border border-border/5 mb-4 sm:mb-6">
                    <button
                      aria-pressed={activeTab === "import"}
                      onClick={() => setActiveTab("import")}
                      className={cn(
                        "flex-1 min-w-0 min-h-11 sm:min-h-0 py-2 px-2 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold transition-all flex items-center justify-center gap-1.5 sm:gap-2",
                        activeTab === "import" ? "bg-primary text-primary-foreground shadow-md" : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <Upload className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Import Sheet</span>
                    </button>
                    <button
                      aria-pressed={activeTab === "isbn"}
                      onClick={() => setActiveTab("isbn")}
                      className={cn(
                        "flex-1 min-w-0 min-h-11 sm:min-h-0 py-2 px-2 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold transition-all flex items-center justify-center gap-1.5 sm:gap-2",
                        activeTab === "isbn" ? "bg-primary text-primary-foreground shadow-md" : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <Play className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">ISBN Fallback</span>
                    </button>
                    <button
                      aria-pressed={activeTab === "export"}
                      onClick={() => setActiveTab("export")}
                      className={cn(
                        "flex-1 min-w-0 min-h-11 sm:min-h-0 py-2 px-2 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold transition-all flex items-center justify-center gap-1.5 sm:gap-2",
                        activeTab === "export" ? "bg-primary text-primary-foreground shadow-md" : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <Download className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Export Data</span>
                    </button>
                  </div>

                  {/* Tab 1: Import Sheet */}
                  {activeTab === "import" && (
                    <div className="flex-1 overflow-y-auto space-y-4 pr-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/10 bg-muted/10 px-4 py-2.5">
                        <span className="text-xs text-muted-foreground font-medium">
                          Optional copy fields include acquisition method (Bought or Donated), acquisition date (YYYY-MM-DD), and price per copy in pesos.
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleDownloadTemplate}
                          className="h-8 rounded-xl gap-1.5 text-[11px] font-bold uppercase tracking-wider shrink-0"
                        >
                          <Download className="h-3.5 w-3.5 text-primary" />
                          Download Template
                        </Button>
                      </div>

                      <div className="border-2 border-dashed border-border/20 rounded-2xl p-8 flex flex-col items-center justify-center bg-muted/5 transition-all hover:border-primary/30 focus-within:ring-2 focus-within:ring-primary relative">
                        <input
                          type="file"
                          aria-label="Choose JSON, CSV or Excel file"
                          accept=".json,.csv,.xlsx,.xls"
                          onChange={handleFileChange}
                          className="absolute inset-0 opacity-0 cursor-pointer"
                          disabled={isParsing || isImporting}
                        />
                        {isParsing ? (
                          <>
                            <Loader2 className="h-8 w-8 text-primary animate-spin mb-3" />
                            <p className="text-sm font-semibold">Reading file content...</p>
                          </>
                        ) : importFile ? (
                          <>
                            <FileSpreadsheet className="h-8 w-8 text-primary mb-3" />
                            <p className="text-sm font-semibold">{importFile.name}</p>
                            <p className="text-xs text-muted-foreground mt-1">{(importFile.size / 1024).toFixed(1)} KB • {register ? register.totalRows.toLocaleString() + " register rows" : parsedBooks.length + " ready rows"}</p>
                            <button
                              disabled={isImporting}
                              onClick={(e) => {
                                e.stopPropagation();
                                setImportFile(null);
                                setParsedBooks([]);
                                setAcquisitionErrors([]);
                                setRegister(null);
                                setImportResults(null);
                              }}
                              className="relative mt-3 text-xs text-destructive font-bold hover:underline"
                            >
                              Remove File
                            </button>
                          </>
                        ) : (
                          <>
                            <Upload className="h-8 w-8 text-muted-foreground/50 mb-3" />
                            <p className="text-sm font-semibold">Choose JSON, CSV or Excel File</p>
                            <p className="text-xs text-muted-foreground mt-1">Drag and drop or click to browse</p>
                            <p className="text-[11px] text-muted-foreground mt-3 uppercase tracking-wider">Required headers: Title, Author (Optional: ISBN, Category, Copies)</p>
                          </>
                        )}
                      </div>

                      {register && importFile && (
                        <RegisterImport
                          fileName={importFile.name}
                          register={register}
                          onBusyChange={setIsImporting}
                          onSaved={() => startTransition(() => router.refresh())}
                        />
                      )}

                      {(parsedBooks.length > 0 || acquisitionErrors.length > 0) && !importResults && (
                        <div className="bg-muted/10 border border-border/10 rounded-2xl p-4 space-y-3">
                          <div className="flex justify-between items-center">
                            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Dry-Run Preview Summary</span>
                            <Badge className="bg-primary/20 text-primary border-none">{parsedBooks.length} Books Detected</Badge>
                          </div>
                          <div className="max-h-32 overflow-y-auto text-xs space-y-1.5 custom-scrollbar pr-1">
                            {parsedBooks.slice(0, 5).map(b => (
                              <div key={b.rowNumber} className="border-b border-border/5 py-1 text-muted-foreground">
                                <div className="flex justify-between gap-2">
                                  <span className="font-semibold text-foreground truncate max-w-[200px]">{b.title}</span>
                                  <span>by {b.author}</span>
                                  <span className="shrink-0">{b.stock} {b.stock === 1 ? "copy" : "copies"}</span>
                                </div>
                                {b.acquisition && (
                                  <p>
                                    {[
                                      b.acquisition.method === "PURCHASED" ? "Bought" : b.acquisition.method === "DONATED" ? "Donated" : null,
                                      b.acquisition.acquiredOn,
                                      b.acquisition.purchasePrice == null ? null : `₱${b.acquisition.purchasePrice} per copy`,
                                    ].filter(Boolean).join(" · ")}
                                  </p>
                                )}
                              </div>
                            ))}
                            {parsedBooks.length > 5 && (
                              <div className="text-center pt-1.5 text-muted-foreground text-[11px]">
                                + {parsedBooks.length - 5} more records
                              </div>
                            )}
                          </div>
                          {acquisitionErrors.length > 0 && (
                            <div role="alert" className="rounded-lg border border-destructive/30 px-3 py-2 text-xs text-destructive">
                              <p className="font-semibold">Rows with invalid acquisition details will be skipped.</p>
                              <ul className="mt-1 max-h-32 list-disc space-y-1 overflow-y-auto pl-4">
                                {acquisitionErrors.map(error => <li key={error}>{error}</li>)}
                              </ul>
                            </div>
                          )}
                          
                          <label className="flex items-center gap-2.5 text-xs text-muted-foreground cursor-pointer select-none pt-1">
                            <input
                              type="checkbox"
                              checked={addCopiesToDuplicates}
                              onChange={(e) => setAddCopiesToDuplicates(e.target.checked)}
                              className="h-4 w-4 rounded border-border text-primary focus:ring-primary/40"
                            />
                            <span>Add copies to existing books when duplicates are found</span>
                          </label>

                          <Button
                            onClick={handleStartImport}
                            disabled={isImporting || isParsing || !importFile || parsedBooks.length === 0}
                            className="w-full h-11 rounded-xl text-xs font-black uppercase tracking-widest bg-primary text-primary-foreground shadow-lg shadow-primary/20"
                          >
                            {isImporting ? (
                              <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Processing Import...
                              </>
                            ) : (
                              "Commit & Import to Catalog"
                            )}
                          </Button>
                        </div>
                      )}

                      {importResults && (
                        <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-2xl p-5 space-y-3">
                          <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                            <CheckCircle2 className="h-5 w-5" />
                            Catalog Rows Imported
                          </div>
                          <div className="grid grid-cols-3 gap-3 text-center py-2 bg-emerald-500/10 rounded-xl">
                            <div>
                              <div className="text-xl font-bold text-emerald-800">{importResults.imported}</div>
                              <div className="text-[11px] text-muted-foreground uppercase font-black">Created</div>
                            </div>
                            <div>
                              <div className="text-xl font-bold text-emerald-800">{importResults.copiesAdded}</div>
                              <div className="text-[11px] text-muted-foreground uppercase font-black">Copies Added</div>
                            </div>
                            <div>
                              <div className="text-xl font-bold text-amber-800">{importResults.duplicates}</div>
                              <div className="text-[11px] text-muted-foreground uppercase font-black">Duplicates</div>
                            </div>
                          </div>
                          {importResults.logs.length > 0 && (
                            <div className="max-h-24 overflow-y-auto text-[11px] font-mono bg-black/40 rounded-lg p-2.5 space-y-1 text-emerald-300 custom-scrollbar">
                              {importResults.logs.map((log, idx) => (
                                <div key={idx}>{log}</div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tab 2: ISBN Lookup */}
                  {activeTab === "isbn" && (
                    <div className="flex-1 overflow-y-auto space-y-4 pr-1 flex flex-col">
                      <div className="space-y-2">
                        <label htmlFor="inventory-isbns" className="text-[11px] font-black uppercase tracking-wider text-muted-foreground ml-1">Paste ISBN List</label>
                        <textarea
                          id="inventory-isbns"
                          placeholder="9780743273565&#10;9780451524935&#10;9780061120084"
                          value={isbnInput}
                          onChange={(e) => setIsbnInput(e.target.value)}
                          disabled={isISBNProcessing}
                          className="h-32 w-full rounded-2xl border border-border/20 bg-muted/5 p-4 text-xs font-medium focus:border-primary/30 focus:bg-background focus:outline-none focus:ring-4 focus:ring-primary/5 placeholder:text-muted-foreground/30 font-mono resize-none"
                        />
                        <span className="text-[11px] text-muted-foreground ml-1 block">One ISBN per line, up to 500 entries. Imports continue when you close this tab. Duplicate ISBNs add copies; missing metadata or covers are flagged for review.</span>
                      </div>

                      {isISBNProcessing && (
                        <div className="bg-primary/5 border border-primary/20 rounded-2xl p-4 space-y-3">
                          <div className="flex justify-between items-center text-xs font-bold">
                            <span className="flex items-center gap-2 text-primary">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Queued import: {isbnProgress.currentIsbn || "Preparing..."}
                            </span>
                            <span>{isbnProgress.current} / {isbnProgress.total}</span>
                          </div>
                          {/* Animated Premium Progress Bar */}
                          <div className="h-2 w-full bg-muted rounded-full overflow-hidden relative">
                            <div 
                              className="h-full bg-gradient-to-r from-primary to-indigo-500 transition-all duration-300 rounded-full"
                              style={{ width: `${(isbnProgress.current / (isbnProgress.total || 1)) * 100}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <Button
                        onClick={handleStartISBNLookup}
                        disabled={isISBNProcessing || !isbnInput.trim()}
                        className="w-full h-11 rounded-xl text-xs font-black uppercase tracking-widest bg-primary text-primary-foreground shadow-lg shadow-primary/20 shrink-0"
                      >
                        {isISBNProcessing ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            Importing ({isbnProgress.current} of {isbnProgress.total})...
                          </>
                        ) : (
                          "Queue ISBN Import"
                        )}
                      </Button>

                      {isbnLogs.length > 0 && (
                        <div className="flex-1 min-h-[140px] flex flex-col">
                          <div className="text-[11px] font-black uppercase tracking-wider text-muted-foreground mb-1 ml-1">Import item status</div>
                          <div className="flex-1 bg-black/40 border border-border/10 rounded-2xl p-3 font-mono text-[11px] space-y-1.5 overflow-y-auto max-h-36 custom-scrollbar">
                            {isbnLogs.map((log, idx) => (
                              <div 
                                key={idx} 
                                className={cn(
                                  "py-0.5 border-b border-white/5",
                                  log.status === "success" && "text-emerald-400",
                                  log.status === "exists" && "text-amber-400",
                                  log.status === "error" && "text-red-400",
                                  log.status === "pending" && "text-muted-foreground"
                                )}
                              >
                                {log.message}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tab 3: Export Data */}
                  {activeTab === "export" && (
                    <div className="flex-1 overflow-y-auto space-y-4 pr-1 flex flex-col justify-start">
                      <div className="text-center max-w-sm mx-auto space-y-1 mb-2">
                        <div className="h-10 w-10 bg-primary/10 rounded-full flex items-center justify-center mx-auto text-primary">
                          <Download className="h-5 w-5" />
                        </div>
                        <h4 className="text-sm font-bold">Export Catalog Elements</h4>
                        <p className="text-[11px] text-muted-foreground">Select columns and download the active catalog in your preferred format.</p>
                      </div>

                      {/* Columns Selector Checklist */}
                      <div className="space-y-2">
                        <div className="flex justify-between items-center px-1">
                          <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <Settings className="h-3.5 w-3.5 text-primary" />
                            Customize Columns ({selectedExportColumns.length} / {AVAILABLE_BOOK_COLUMNS.length})
                          </label>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedExportColumns(AVAILABLE_BOOK_COLUMNS.map(c => c.id))}
                              className="text-[11px] font-bold text-primary hover:underline bg-transparent border-0 p-0"
                            >
                              Select All
                            </button>
                            <span className="text-[11px] text-muted-foreground">|</span>
                            <button
                              type="button"
                              onClick={() => setSelectedExportColumns([])}
                              className="text-[11px] font-bold text-muted-foreground hover:text-foreground hover:underline bg-transparent border-0 p-0"
                            >
                              Clear
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-2xl bg-muted/10 border border-border/10 max-h-[160px] overflow-y-auto custom-scrollbar">
                          {AVAILABLE_BOOK_COLUMNS.map((col) => {
                            const isSelected = selectedExportColumns.includes(col.id);
                            return (
                              <label
                                key={col.id}
                                className={cn(
                                  "flex items-start gap-2 p-1.5 rounded-xl border border-transparent cursor-pointer transition-all hover:bg-muted/20 select-none",
                                  isSelected ? "bg-muted/10 border-border/5" : "opacity-60 hover:opacity-100"
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => {
                                    setSelectedExportColumns(prev =>
                                      prev.includes(col.id)
                                        ? prev.filter(id => id !== col.id)
                                        : [...prev, col.id]
                                    );
                                  }}
                                  className="mt-0.5 accent-primary h-3.5 w-3.5 rounded border-border/20 cursor-pointer"
                                />
                                <span className="min-w-0">
                                  <span className="text-xs font-bold block">{col.label}</span>
                                  <span className="text-[11px] text-muted-foreground leading-tight block truncate">
                                    {col.desc}
                                  </span>
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      {/* View Report Preview Button */}
                      <div className="flex items-center justify-between gap-2 rounded-2xl border border-border/10 bg-muted/10 px-4 py-2.5">
                        <span className="text-xs text-muted-foreground font-medium truncate">
                          {exportFilterSummary}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleViewReport}
                          disabled={isLoadingReport || selectedExportColumns.length === 0}
                          className="h-8 rounded-xl gap-1.5 text-[11px] font-bold uppercase tracking-wider shrink-0"
                        >
                          {isLoadingReport ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Eye className="h-3.5 w-3.5 text-primary" />
                          )}
                          View Report
                        </Button>
                      </div>

                      {/* Export buttons grid (4 items: Excel, CSV, JSON, ZIP) */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                        {/* Excel Export */}
                        <Button
                          variant="outline"
                          onClick={handleExportExcel}
                          disabled={isExportingExcel || selectedExportColumns.length === 0}
                          className="h-24 rounded-2xl flex flex-col justify-center gap-2 border-border/10 hover:border-emerald-500/30 hover:bg-emerald-500/5 transition-all text-center"
                        >
                          {isExportingExcel ? (
                            <Loader2 className="h-5 w-5 animate-spin text-emerald-500" />
                          ) : (
                            <FileSpreadsheet className="h-5 w-5 text-emerald-500" />
                          )}
                          <div className="w-full">
                            <span className="block text-[11px] font-black uppercase tracking-wider text-foreground">Spreadsheet</span>
                            <span className="block text-[11px] text-muted-foreground font-semibold">Excel (.xlsx)</span>
                          </div>
                        </Button>

                        {/* CSV Export */}
                        <Button
                          variant="outline"
                          onClick={handleExportCSV}
                          disabled={isExportingCSV || selectedExportColumns.length === 0}
                          className="h-24 rounded-2xl flex flex-col justify-center gap-2 border-border/10 hover:border-blue-500/30 hover:bg-blue-500/5 transition-all text-center"
                        >
                          {isExportingCSV ? (
                            <Loader2 className="h-5 w-5 animate-spin text-blue-500" />
                          ) : (
                            <FileCode className="h-5 w-5 text-blue-500" />
                          )}
                          <div className="w-full">
                            <span className="block text-[11px] font-black uppercase tracking-wider text-foreground">Text CSV</span>
                            <span className="block text-[11px] text-muted-foreground font-semibold">Comma-Sep (.csv)</span>
                          </div>
                        </Button>

                        {/* JSON Export */}
                        <Button
                          variant="outline"
                          onClick={handleExportJSON}
                          disabled={isExportingJSON || selectedExportColumns.length === 0}
                          className="h-24 rounded-2xl flex flex-col justify-center gap-2 border-border/10 hover:border-amber-500/30 hover:bg-amber-500/5 transition-all text-center"
                        >
                          {isExportingJSON ? (
                            <Loader2 className="h-5 w-5 animate-spin text-amber-500" />
                          ) : (
                            <FileCode className="h-5 w-5 text-amber-500" />
                          )}
                          <div className="w-full">
                            <span className="block text-[11px] font-black uppercase tracking-wider text-foreground">JSON Data</span>
                            <span className="block text-[11px] text-muted-foreground font-semibold">Developer (.json)</span>
                          </div>
                        </Button>

                        {/* ZIP Export */}
                        <Button
                          variant="outline"
                          onClick={handleExportCoversZip}
                          disabled={isExportingZip}
                          className="h-24 rounded-2xl flex flex-col justify-center gap-2 border-border/10 hover:border-indigo-500/30 hover:bg-indigo-500/5 transition-all text-center"
                        >
                          {isExportingZip ? (
                            <Loader2 className="h-5 w-5 animate-spin text-indigo-500" />
                          ) : (
                            <ImageIcon className="h-5 w-5 text-indigo-500" />
                          )}
                          <div className="w-full">
                            <span className="block text-[11px] font-black uppercase tracking-wider text-foreground">Covers ZIP</span>
                            <span className="block text-[11px] text-muted-foreground font-semibold">Images (.zip)</span>
                          </div>
                        </Button>
                      </div>
                      <PrintLabelsByAccession />
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/10 bg-muted/10 px-4 py-2.5">
                        <span className="text-xs text-muted-foreground">One row per accession, including copies of archived titles.</span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleExportCopyRecords}
                          disabled={isExportingCopyRecords}
                        >
                          {isExportingCopyRecords ? <Loader2 className="animate-spin" /> : <Download />}
                          Copy Records CSV
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="pt-4 border border-t border-border/10 flex justify-end shrink-0">
                    <DialogClose asChild>
                      <Button variant="outline" className="h-10 rounded-xl px-5 text-xs font-bold tracking-wide border-border/10">
                        Close Panel
                      </Button>
                    </DialogClose>
                  </div>
                </DialogContent>
              </Dialog>

            </div>
          )}
          </div>
        </div>
      </div>
      <div className={cn("transition-opacity duration-200", isPending && "opacity-50 pointer-events-none")}>
        {books.length === 0 && !isSearchSettled ? (
          // Don't claim "empty" while a search is still in flight.
          <div role="status" className="flex min-h-[320px] items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Searching...
          </div>
        ) : viewMode === "table" ? (
          <InventoryTable
            books={books}
            canManage={canManage}
            hasActiveFilters={hasActiveFilters}
            onClearFilters={clearAllFilters}
            columnSort={(column) => bookColumnSort(sortBy, column, setSortBy)}
          />
        ) : (
          <InventoryGrid
            books={books}
            canManage={canManage}
            isStudentView={isStudentView}
            reservations={reservations}
            hasActiveFilters={hasActiveFilters}
            onClearFilters={clearAllFilters}
          />
        )}
      </div>

      {totalItems > 0 && (
        <CompactPagination
          page={page}
          totalItems={totalItems}
          pageSize={pageSize}
          onPageChange={setPage}
          variant="default"
          itemLabel="books"
        />
      )}
      </div>

      <InventoryReportPreview
        open={isReportPreviewOpen}
        onOpenChange={setIsReportPreviewOpen}
        rows={reportPreviewRows}
        columnHeaders={selectedColumnHeaders}
        filterSummary={exportFilterSummary}
        onExportExcel={handleExportExcel}
        isExporting={isExportingExcel}
      />
    </div>
  );
}
