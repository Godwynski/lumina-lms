/** Moves to a field that needs correcting. Safari on phones focuses it without scrolling, so this does both. */
export function focusField(field: HTMLElement | null | undefined) {
  field?.focus({ preventScroll: true });
  field?.scrollIntoView?.({ block: "center" });
}
