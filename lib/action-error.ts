/** What to tell the user about something that threw. A lost connection arrives as the browser's own TypeError. */
export function errorText(error: unknown, fallback: string): string {
  if (error instanceof TypeError) {
    return /fetch|network|load failed/i.test(error.message) ? "No connection. Check your internet, then try again." : fallback;
  }
  return error instanceof Error && error.message ? error.message : fallback;
}

/** The message to show for a failed server action: the first field problem when validation failed. */
export function actionErrorMessage(result: { error: string; validationErrors?: Record<string, string[]> }): string {
  if (result.error === "Validation failed" && result.validationErrors) {
    const first = Object.values(result.validationErrors).flat().find(Boolean);
    if (first) return first;
  }
  return result.error;
}
