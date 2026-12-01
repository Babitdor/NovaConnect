import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { getItem, setItem } from './storage';

/**
 * Phosphor (DESIGN.md): one cold plate, two lights. Dark is the unlit screen,
 * light is the same plate in daylight: a designed pair, not a filter. Red
 * (proof) and the live dot are signals, never decoration.
 */
const dark = {
  ground: '#030E3E',
  panel: '#131B5D',
  ink: '#FAD9B6',
  accent: '#F7B98A',
  proof: '#B96F6E',
  live: '#B3A7AC',
  muted: 'rgba(250, 217, 182, 0.72)',
  line: 'rgba(250, 217, 182, 0.26)',
  screen: '#0A1215',
};

const light: typeof dark = {
  ground: '#FAD9B6',
  panel: '#FFFFFF',
  ink: '#0A1215',
  accent: '#9E4A52',
  proof: '#9E4A52',
  live: '#6B5B7A',
  muted: 'rgba(10, 18, 21, 0.74)',
  line: 'rgba(10, 18, 21, 0.22)',
  screen: '#FFF7EC',
};

export type Palette = typeof dark;
export type Appearance = 'system' | 'dark' | 'light';

/**
 * Instrument Serif is the engraved display voice (titles, die headers);
 * Geist Mono is the body and every measured string. The keys are the names
 * useFonts registers; before they load, the platform fonts stand in.
 */
export const fonts = {
  display: 'InstrumentSerif_400Regular',
  displayItalic: 'InstrumentSerif_400Regular_Italic',
  mono: 'GeistMono_400Regular',
  monoMedium: 'GeistMono_500Medium',
  monoBold: 'GeistMono_600SemiBold',
};

/** Type scale: body 16/1.6, metadata never below 11. */
export const type = {
  body: { fontFamily: fonts.mono, fontSize: 15, lineHeight: 24 },
  small: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 20 },
  meta: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 18 },
  chip: { fontFamily: fonts.monoMedium, fontSize: 11, letterSpacing: 1.2 },
  title: { fontFamily: fonts.display, fontSize: 26, lineHeight: 30, letterSpacing: -0.3 },
  headline: { fontFamily: fonts.display, fontSize: 38, lineHeight: 40, letterSpacing: -0.6 },
} as const;

const KEY = 'novaconnect.appearance';

type Theme = {
  palette: Palette;
  scheme: 'dark' | 'light';
  appearance: Appearance;
  setAppearance: (value: Appearance) => void;
};

const ThemeContext = createContext<Theme | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [appearance, setStored] = useState<Appearance>('system');

  useEffect(() => {
    getItem(KEY)
      .then((value) => {
        if (value === 'dark' || value === 'light' || value === 'system') setStored(value);
      })
      .catch(() => {});
  }, []);

  const setAppearance = useCallback((value: Appearance) => {
    setStored(value);
    setItem(KEY, value).catch(() => {});
  }, []);

  const scheme = appearance === 'system' ? (system === 'light' ? 'light' : 'dark') : appearance;
  const value = useMemo(
    () => ({ palette: scheme === 'light' ? light : dark, scheme, appearance, setAppearance }),
    [scheme, appearance, setAppearance],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('useTheme must be used inside ThemeProvider');
  return theme;
}

export function usePalette(): Palette {
  return useTheme().palette;
}
