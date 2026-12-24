/**
 * Unified utility to detect AbortErrors across the application.
 * This handles browser DOMExceptions, Node.js AbortErrors, and Supabase client aborts.
 */
export function isAbortError(error: unknown): boolean {
  if (!error) return false;

  // Basic check for Error objects
  if (error instanceof Error) {
    if (error.name === 'AbortError' || error.name === 'CanceledError') return true;
    const code = (error as { code?: number | string }).code;
    if (code === 20 || code === 'ECONNRESET') return true;
  }

  // Supabase/PostgREST specific error objects
  const errObj = error as Record<string, unknown>;
  if (errObj.name === 'AbortError' || errObj.message === 'FetchError: request to ... aborted') return true;
  
  // Standard string checks for raw errors
  const message = String(errObj.message || error).toLowerCase();
  if (message.includes('aborted') || message.includes('abort_err')) return true;

  return false;
}

export const ACCOUNT_BLOCKED_MESSAGE = 'This account is not active. Please contact the library.';

/**
 * The part of an error a person may see. Database and network errors carry a code and can name tables
 * or constraints; only the messages our own SQL raises on purpose (P0001) are written for people.
 */
export function publicErrorMessage(error: unknown): string {
  const { message, code } = (error ?? {}) as { message?: string; code?: unknown };
  // PGRST116: no such row. 22P02: a malformed record ID that Postgres cannot read as a uuid.
  if (code === 'PGRST116' || code === '22P02' || /invalid input syntax for type uuid/i.test(message ?? '')) {
    return 'That record could not be found. Refresh the page and try again.';
  }
  if (code === '23505') return 'That value is already used by another record.';
  if (!message || (typeof code === 'string' && code !== 'P0001')) return 'An unexpected error occurred. Please try again.';
  return message;
}
