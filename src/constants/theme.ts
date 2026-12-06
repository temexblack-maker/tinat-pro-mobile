/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform, type ViewStyle } from 'react-native';

export const Colors = {
  light: {
    text: '#0F1E36',
    background: '#F4F6FB',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#E2E8F0',
    textSecondary: '#64748B',
  },
  dark: {
    text: '#FFFFFF',
    background: '#0F1E36',
    backgroundElement: '#1B3154',
    backgroundSelected: '#253D66',
    textSecondary: '#CBD5E1',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const FontFamily = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
} as const;

export const Fonts = Platform.select({
  ios: {
    sans: FontFamily.regular,
    serif: 'ui-serif',
    rounded: FontFamily.semibold,
    mono: 'ui-monospace',
  },
  default: {
    sans: FontFamily.regular,
    serif: 'serif',
    rounded: FontFamily.semibold,
    mono: 'monospace',
  },
  web: {
    sans: `'Plus Jakarta Sans', var(--font-display), sans-serif`,
    serif: 'var(--font-serif)',
    rounded: `'Plus Jakarta Sans', var(--font-rounded), sans-serif`,
    mono: 'var(--font-mono)',
  },
});

export const Surface = {
  canvas: '#F4F6FB',
  card: '#FFFFFF',
  border: '#E2E8F0',
  cardRadius: 18,
  navy: '#0F1E36',
  blue: '#2563EB',
  indigo: '#3730A3',
  gold: '#D9A441',
} as const;

export const CARD_SHADOW: ViewStyle = {
  shadowColor: '#0F1E36',
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.06,
  shadowRadius: 12,
  elevation: 3,
};

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
