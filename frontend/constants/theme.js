import React, { createContext, useContext, useEffect, useState } from "react";
import { Appearance, useColorScheme } from "react-native";

export const LIGHT_THEME = {
  isDark: false,
  background: "#f5f6f8",
  surface: "#ffffff",
  surfaceElevated: "#fafbfc",
  surfaceMuted: "#f0f2f5",
  surfaceAccent: "#eef6ff",
  border: "#e4e6eb",
  borderStrong: "#ccc",
  borderAccent: "#d0e3ff",
  text: "#1c1e21",
  textSecondary: "#606770",
  textMuted: "#8a8d91",
  primary: "#4A90E2",
  primarySoft: "#e8f2ff",
  categoryActiveBg: "#24292e",
  success: "#34A853",
  warning: "#FF9500",
  dangerBg: "#ffebee",
  dangerText: "#d32f2f",
  modalBackdrop: "rgba(0,0,0,0.45)",
};

export const DARK_THEME = {
  isDark: true,
  background: "#0f1115",
  surface: "#181b21",
  surfaceElevated: "#20242c",
  surfaceMuted: "#252a34",
  surfaceAccent: "#16263b",
  border: "#2b313c",
  borderStrong: "#3b4252",
  borderAccent: "#294970",
  text: "#f0f3f7",
  textSecondary: "#a8b0bc",
  textMuted: "#7d8594",
  primary: "#5aa2f8",
  primarySoft: "#1a2f4a",
  categoryActiveBg: "#4A90E2",
  success: "#34A853",
  warning: "#FF9500",
  dangerBg: "#3b181c",
  dangerText: "#ff8a80",
  modalBackdrop: "rgba(0,0,0,0.68)",
};

const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
  const hookScheme = useColorScheme();
  const [scheme, setScheme] = useState(
    () => hookScheme || Appearance.getColorScheme() || "light"
  );

  useEffect(() => {
    if (hookScheme) {
      setScheme(hookScheme);
    }
  }, [hookScheme]);

  useEffect(() => {
    const sub = Appearance.addChangeListener(({ colorScheme }) => {
      if (colorScheme) {
        setScheme(colorScheme);
      }
    });
    return () => sub.remove();
  }, []);

  const theme = scheme === "dark" ? DARK_THEME : LIGHT_THEME;
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useAppTheme() {
  const ctx = useContext(ThemeContext);
  const scheme = useColorScheme();
  if (ctx) return ctx;
  return scheme === "dark" ? DARK_THEME : LIGHT_THEME;
}
