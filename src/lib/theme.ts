import { useColorScheme } from 'react-native';

/** Phosphor, the NovaConnect palette: an unlit screen at night, cold paper by day. */
const dark = {
  ground: '#030E3E',
  panel: '#131B5D',
  ink: '#FAD9B6',
  accent: '#F7B98A',
  proof: '#B96F6E',
  live: '#B3A7AC',
  muted: 'rgba(250, 217, 182, 0.72)',
  line: 'rgba(250, 217, 182, 0.26)',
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
};

export type Palette = typeof dark;

export const mono = 'monospace';

export function usePalette(): Palette {
  return useColorScheme() === 'light' ? light : dark;
}
