"use client";

import { useEffect, useRef, useState } from "react";

/** Measured width of an element, so chart text stays at its real size instead of being scaled. */
export function useWidth<T extends HTMLElement>(initial = 640) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return { ref, width };
}
