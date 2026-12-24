"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { applyTheme, getActiveTheme, resolveTheme, THEME_STORAGE_KEY, type Theme } from "@/lib/theme";

interface ThemeToggleProps {
  variant?: "sidebar" | "pill";
  className?: string;
}

export function ThemeToggle({ variant = "sidebar", className = "" }: ThemeToggleProps) {
  const [theme, setTheme] = useState<Theme>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setTheme(getActiveTheme());
    setMounted(true);

    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
      setTheme(applyTheme(resolveTheme(event.newValue, prefersDark), false));
    };

    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onMediaChange = (event: MediaQueryListEvent) => {
      try {
        if (localStorage.getItem(THEME_STORAGE_KEY)) return;
      } catch {
        // Ignore storage read errors.
      }
      setTheme(applyTheme(event.matches ? "dark" : "light", false));
    };

    window.addEventListener("storage", onStorage);
    media?.addEventListener("change", onMediaChange);
    return () => {
      window.removeEventListener("storage", onStorage);
      media?.removeEventListener("change", onMediaChange);
    };
  }, []);

  const isDark = mounted && theme === "dark";
  const nextTheme: Theme = isDark ? "light" : "dark";
  const actionLabel = isDark ? "Switch to light mode" : "Switch to dark mode";
  const shortLabel = isDark ? "Dark" : "Light";

  function toggle() {
    setTheme(applyTheme(nextTheme));
  }

  if (variant === "pill") {
    return (
      <button
        type="button"
        className={`clay-button small theme-pill-toggle ${className}`.trim()}
        aria-label={actionLabel}
        aria-pressed={isDark}
        title={actionLabel}
        onClick={toggle}
      >
        {isDark ? <Moon /> : <Sun />}
        <span>{shortLabel}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`side-link theme-toggle ${className}`.trim()}
      aria-label={actionLabel}
      aria-pressed={isDark}
      title={actionLabel}
      onClick={toggle}
    >
      {isDark ? <Moon /> : <Sun />}
      <small>{shortLabel}</small>
    </button>
  );
}
