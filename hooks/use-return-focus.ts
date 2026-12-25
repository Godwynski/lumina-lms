import { useEffect, useRef, type RefObject } from 'react';

/** When a form in the page closes, the browser drops the focus. This puts it on `target`, as closing a pop-up does. */
export function useReturnFocus(isOpen: boolean, target: RefObject<HTMLElement | null>) {
  const wasOpen = useRef(isOpen);
  useEffect(() => {
    // Someone who already moved on keeps their place.
    if (wasOpen.current && !isOpen && document.activeElement === document.body) target.current?.focus();
    wasOpen.current = isOpen;
  }, [isOpen, target]);
}
