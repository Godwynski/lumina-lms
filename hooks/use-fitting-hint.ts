import { useEffect, useRef, useState } from "react";

/**
 * The hint text of a field, for spreading on an `Input`. A hint cannot wrap, so a field too narrow
 * for the full one shows the short one instead of cutting it with "…".
 */
export function useFittingHint(hint: string, shortHint: string) {
  const ref = useRef<HTMLInputElement>(null);
  const [fits, setFits] = useState(true);

  useEffect(() => {
    const field = ref.current;
    if (!field || hint === shortHint) return;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const pen = document.createElement("canvas").getContext("2d");
      if (!pen) return;
      const text = getComputedStyle(field, "::placeholder");
      pen.font = `${text.fontWeight} ${text.fontSize} ${text.fontFamily}`;
      setFits(pen.measureText(hint).width <= contentRect.width);
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [hint, shortHint]);

  return { ref, placeholder: fits ? hint : shortHint };
}
