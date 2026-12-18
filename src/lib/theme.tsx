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
  raised: 'rgba(250, 217, 182, 0.09)',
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
  raised: 'rgba(10, 18, 21, 0.07)',
  line: 'rgba(10, 18, 21, 0.22)',
  screen: '#FFF7EC',
};

export type Palette = typeof dark;

/** More plates for the same press: each is a full, designed pair of ground and lights. */
const neon: Palette = {
  ground: '#07110F',
  panel: '#0D1D19',
  ink: '#CFE8DC',
  accent: '#39E58C',
  proof: '#FF5C7A',
  live: '#F5B740',
  muted: 'rgba(207, 232, 220, 0.70)',
  raised: 'rgba(207, 232, 220, 0.09)',
  line: 'rgba(57, 229, 140, 0.28)',
  screen: '#030807',
};

const amber: Palette = {
  ground: '#140C02',
  panel: '#22160A',
  ink: '#FFD9A0',
  accent: '#FFB000',
  proof: '#FF5F3A',
  live: '#9FD86B',
  muted: 'rgba(255, 217, 160, 0.70)',
  raised: 'rgba(255, 217, 160, 0.09)',
  line: 'rgba(255, 176, 0, 0.28)',
  screen: '#0A0601',
};

const midnight: Palette = {
  ground: '#0B1020',
  panel: '#141B33',
  ink: '#E3E8F7',
  accent: '#7AA2F7',
  proof: '#F7768E',
  live: '#9ECE6A',
  muted: 'rgba(227, 232, 247, 0.70)',
  raised: 'rgba(227, 232, 247, 0.09)',
  line: 'rgba(122, 162, 247, 0.26)',
  screen: '#070A14',
};

const synth: Palette = {
  ground: '#1A1023',
  panel: '#26173A',
  ink: '#F8E1F4',
  accent: '#FF7AC6',
  proof: '#FF5370',
  live: '#7FDBCA',
  muted: 'rgba(248, 225, 244, 0.70)',
  raised: 'rgba(248, 225, 244, 0.09)',
  line: 'rgba(255, 122, 198, 0.26)',
  screen: '#100817',
};

const paper: Palette = {
  ground: '#F4F1EA',
  panel: '#FFFFFF',
  ink: '#1C1B19',
  accent: '#2F5D50',
  proof: '#B3261E',
  live: '#2E7D32',
  muted: 'rgba(28, 27, 25, 0.72)',
  raised: 'rgba(28, 27, 25, 0.09)',
  line: 'rgba(28, 27, 25, 0.20)',
  screen: '#FFFFFF',
};

export const THEMES = {
  dark: { label: 'Phosphor', caption: 'The unlit screen', scheme: 'dark', palette: dark },
  light: { label: 'Daylight', caption: 'Phosphor in daylight', scheme: 'light', palette: light },
  neon: { label: 'Neon', caption: 'Terminal green', scheme: 'dark', palette: neon },
  amber: { label: 'Amber', caption: 'Old CRT glow', scheme: 'dark', palette: amber },
  midnight: { label: 'Midnight', caption: 'Cool blue night', scheme: 'dark', palette: midnight },
  synth: { label: 'Synth', caption: 'Pink and teal', scheme: 'dark', palette: synth },
  paper: { label: 'Paper', caption: 'Ink on paper', scheme: 'light', palette: paper },
} as const satisfies Record<string, { label: string; caption: string; scheme: 'dark' | 'light'; palette: Palette }>;

export type ThemeId = keyof typeof THEMES;
/** "system" is Phosphor, following the phone's dark or light setting. */
export type Appearance = 'system' | ThemeId;
const isAppearance = (value: unknown): value is Appearance => value === 'system' || (typeof value === 'string' && value in THEMES);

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

/**
 * Geometry. The layout is rounded (pills, circles, a curved content card); the
 * edge is still a hairline, never a shadow or a blur.
 */
export const radius = { pill: 999, card: 32, plate: 20, field: 16, chip: 10 } as const;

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
const AWAKE_KEY = 'novaconnect.keepAwake';

type Theme = {
  palette: Palette;
  scheme: 'dark' | 'light';
  appearance: Appearance;
  setAppearance: (value: Appearance) => void;
  /** Keep the screen on while Nova works. */
  keepAwake: boolean;
  setKeepAwake: (value: boolean) => void;
};

const ThemeContext = createContext<Theme | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [appearance, setStored] = useState<Appearance>('system');

  const [keepAwake, setAwake] = useState(true);

  useEffect(() => {
    getItem(KEY)
      .then((value) => {
        if (isAppearance(value)) setStored(value);
      })
      .catch(() => {});
    getItem(AWAKE_KEY)
      .then((value) => value === 'off' && setAwake(false))
      .catch(() => {});
  }, []);

  const setKeepAwake = useCallback((value: boolean) => {
    setAwake(value);
    setItem(AWAKE_KEY, value ? 'on' : 'off').catch(() => {});
  }, []);

  const setAppearance = useCallback((value: Appearance) => {
    setStored(value);
    setItem(KEY, value).catch(() => {});
  }, []);

  const theme = THEMES[appearance === 'system' ? (system === 'light' ? 'light' : 'dark') : appearance];
  const value = useMemo(
    () => ({ palette: theme.palette as Palette, scheme: theme.scheme, appearance, setAppearance, keepAwake, setKeepAwake }),
    [theme, appearance, setAppearance, keepAwake, setKeepAwake],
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
