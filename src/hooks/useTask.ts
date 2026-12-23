"use client";

import { useEffect, useState } from "react";

/** Runs a memoized async function and keeps only the answer to the latest one. `null` = nothing to do. */
export function useTask<T>(fn: (() => Promise<T>) | null) {
  const [s, set] = useState<{ fn: (() => Promise<T>) | null; data: T | null; error: string | null }>({ fn: null, data: null, error: null });
  useEffect(() => {
    if (!fn) return;
    let off = false;
    fn().then(
      (data) => !off && set({ fn, data, error: null }),
      (e: unknown) => !off && set({ fn, data: null, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      off = true;
    };
  }, [fn]);
  const fresh = s.fn === fn;
  return { data: fresh ? s.data : null, error: fresh ? s.error : null, loading: fn !== null && !fresh };
}
