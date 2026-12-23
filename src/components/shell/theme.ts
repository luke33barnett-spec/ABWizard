"use client";

import { useSyncExternalStore } from "react";
import { THEME_KEY as KEY } from "@/components/shell/theme-script";

export type ThemeChoice = "dark" | "light" | "system";
const listeners = new Set<() => void>();
const read = (): ThemeChoice => {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "system" ? v : "dark";
  } catch {
    return "dark";
  }
};
function apply() {
  const c = read();
  document.documentElement.dataset.theme = c === "system" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : c;
}
export function setTheme(c: ThemeChoice) {
  try {
    localStorage.setItem(KEY, c);
  } catch {
    /* not remembered in private windows */
  }
  apply();
  listeners.forEach((l) => l());
}
export function useTheme(): ThemeChoice {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      const mq = matchMedia("(prefers-color-scheme: light)");
      mq.addEventListener("change", apply);
      return () => {
        listeners.delete(cb);
        mq.removeEventListener("change", apply);
      };
    },
    read,
    () => "dark",
  );
}
