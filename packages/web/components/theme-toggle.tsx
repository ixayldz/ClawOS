"use client";

import { useEffect, useState } from "react";

type Theme = "light" | "dark";

function setTheme(theme: Theme): void {
  document.documentElement.setAttribute("data-theme", theme);
  window.localStorage.setItem("clawos_theme", theme);
}

export function ThemeToggle() {
  const [theme, setThemeState] = useState<Theme>("light");

  useEffect(() => {
    const stored = window.localStorage.getItem("clawos_theme");
    if (stored === "dark" || stored === "light") {
      setThemeState(stored);
      setTheme(stored);
      return;
    }

    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const initial = prefersDark ? "dark" : "light";
    setThemeState(initial);
    setTheme(initial);
  }, []);

  return (
    <button
      type="button"
      className="sidebar-footer-btn"
      onClick={() => {
        const next = theme === "light" ? "dark" : "light";
        setThemeState(next);
        setTheme(next);
      }}
    >
      <span className="nav-icon">{theme === "light" ? "🌙" : "☀️"}</span>
      {theme === "light" ? "Dark mode" : "Light mode"}
    </button>
  );
}
