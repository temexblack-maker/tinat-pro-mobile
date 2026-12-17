import AsyncStorage from '@react-native-async-storage/async-storage';
import { colorScheme } from 'nativewind';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance } from 'react-native';

export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = '@tinat_theme_mode_v1';

export interface ThemePalette {
  background: string;
  card: string;
  cardAlt: string;
  inputBg: string;
  border: string;
  text: string;
  textSecondary: string;
  accent: string;
  accentSoft: string;
  tabBg: string;
  tabBorder: string;
  shadowColor: string;
}

export const THEME_PALETTE: Record<ThemeMode, ThemePalette> = {
  light: {
    background: '#F4F6FB',
    card: '#FFFFFF',
    cardAlt: '#F8FAFC',
    inputBg: '#F4F6FB',
    border: '#E2E8F0',
    text: '#0F1E36',
    textSecondary: '#64748B',
    accent: '#2563EB',
    accentSoft: '#EFF6FF',
    tabBg: '#FFFFFF',
    tabBorder: '#E2E8F0',
    shadowColor: '#0F1E36',
  },
  dark: {
    background: '#0B1120',
    card: '#151F32',
    cardAlt: '#1C2942',
    inputBg: '#1E293B',
    border: '#283548',
    text: '#F8FAFC',
    textSecondary: '#94A3B8',
    accent: '#3B82F6',
    accentSoft: '#172554',
    tabBg: '#151F32',
    tabBorder: '#283548',
    shadowColor: '#000000',
  },
};

interface ThemeContextValue {
  theme: ThemeMode;
  isDark: boolean;
  colors: ThemePalette;
  ready: boolean;
  setTheme: (mode: ThemeMode) => Promise<void>;
  toggleTheme: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  isDark: false,
  colors: THEME_PALETTE.light,
  ready: false,
  setTheme: async () => {},
  toggleTheme: async () => {},
});

function applyNativeScheme(mode: ThemeMode) {
  try {
    colorScheme.set(mode);
  } catch {
    // Ignore on platforms where NativeWind colorScheme is not active
  }
  try {
    Appearance.setColorScheme?.(mode);
  } catch {
    // Ignore if platform doesn't support imperative Appearance override
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>('light');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((saved) => {
        if (!active) return;
        const resolved: ThemeMode = saved === 'dark' ? 'dark' : 'light';
        setThemeState(resolved);
        applyNativeScheme(resolved);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setReady(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const setTheme = useCallback(async (mode: ThemeMode) => {
    setThemeState(mode);
    applyNativeScheme(mode);
    await AsyncStorage.setItem(THEME_STORAGE_KEY, mode).catch(() => {});
  }, []);

  const toggleTheme = useCallback(async () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    await setTheme(next);
  }, [setTheme, theme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      isDark: theme === 'dark',
      colors: THEME_PALETTE[theme],
      ready,
      setTheme,
      toggleTheme,
    }),
    [ready, setTheme, theme, toggleTheme]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
