// Shared by the server schemas and the forms. Kept apart from the schemas so forms don't load zod.

/** Same limit as the accession register import, so imported titles can be edited. */
export const MAX_BOOK_TITLE_LENGTH = 500;

export const CATEGORY_NAME_MAX = 100;
export const CATEGORY_SLUG_MAX = 100;
export const CATEGORY_DESCRIPTION_MAX = 500;
