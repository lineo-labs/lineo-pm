import { useState } from "react";

const KEY = "lineo.theme";
export type Theme = "dark" | "light";

/** The theme lives on <html>; index.html applies the saved one before the first paint. */
export const useTheme = (): [Theme, () => void] => {
  const [theme, setTheme] = useState<Theme>(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    if (next === "light") document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", next === "light" ? "#fcfcfb" : "#0c0c0f");
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      /* storage unavailable */
    }
    setTheme(next);
  };
  return [theme, toggle];
};
