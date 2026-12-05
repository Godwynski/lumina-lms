// Panels that float above every page (the catalog import progress panel) carry this attribute.
// Modal dialogs must not close, or swallow clicks, when one of these panels is used.
export const FLOATING_PANEL_ATTR = "data-floating-panel"

type OutsideEvent = { target: EventTarget | null; preventDefault(): void }

/** Wraps a Radix onInteractOutside handler so clicks inside a floating panel keep the dialog open. */
export function keepOpenForFloatingPanel<E extends OutsideEvent>(handler?: (event: E) => void) {
  return (event: E) => {
    handler?.(event)
    if (event.target instanceof Element && event.target.closest(`[${FLOATING_PANEL_ATTR}]`)) event.preventDefault()
  }
}
