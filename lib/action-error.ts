/** The message to show for a failed server action: the first field problem when validation failed. */
export function actionErrorMessage(result: { error: string; validationErrors?: Record<string, string[]> }): string {
  if (result.error === "Validation failed" && result.validationErrors) {
    const first = Object.values(result.validationErrors).flat().find(Boolean);
    if (first) return first;
  }
  return result.error;
}
