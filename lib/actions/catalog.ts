/** The catalog's server actions in one place, so screens import from "@/lib/actions/catalog". */

// Categories
export {
  getCategories,
} from './catalog/categories';

// Books
export {
  getBooks,
  createBook,
  updateBook,
  softDeleteBook,
  restoreBook,
} from './catalog/books';

// Copies
export {
  updateBookCopyStatus,
  updateCopyAcquisition,
  updateCopyDetails,
  recordCopyDisposition,
  addBookCopies,
  getBookPublicDetails,
  getBookAdminDetails,
} from './catalog/copies';

// Export, labels and import
export { getBooksForExport, getCopyRecordsForExport } from './catalog/export';
export { getLabelsForCopies, getLabelsForSelection } from './catalog/labels';
export { batchImportBooks, previewBatchImport, getSavedRegisterCopies, importRegisterBatch } from './catalog/import';

export type { ImportRowOutcome } from '@/lib/catalog-import-plan';
export type { AdminReservationQueueEntry } from './catalog/copies';
