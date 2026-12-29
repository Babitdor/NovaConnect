/** What this app remembers about how you like it, and its defaults. */
export const TEXT_SIZES = { small: 0.88, normal: 1, large: 1.15, larger: 1.3 } as const;
export type TextSize = keyof typeof TEXT_SIZES;

export type Prefs = {
  /** Notifications from the paired computers. */
  notifications: boolean;
  haptics: boolean;
  /** Nothing moves, whatever the phone's own setting. */
  still: boolean;
  textSize: TextSize;
  /** Show Nova's reasoning lines in the chat. */
  reasoning: boolean;
  /** The row of suggested commands above the composer. */
  shortcuts: boolean;
  /** Keep the relay link open while the app is in the background (Android). */
  stayConnected: boolean;
};

export const DEFAULT_PREFS: Prefs = { notifications: true, haptics: true, still: false, textSize: 'normal', reasoning: true, shortcuts: true, stayConnected: true };

/** Saved preferences, with anything missing or damaged at its default. */
export function parsePrefs(raw: string | null): Prefs {
  let saved: Record<string, unknown> = {};
  try {
    const value = JSON.parse(raw ?? '{}');
    if (value && typeof value === 'object') saved = value;
  } catch {
    // damaged: start from the defaults
  }
  const flag = (key: Exclude<keyof Prefs, 'textSize'>) => (typeof saved[key] === 'boolean' ? (saved[key] as boolean) : DEFAULT_PREFS[key]);
  return {
    notifications: flag('notifications'),
    haptics: flag('haptics'),
    still: flag('still'),
    textSize: typeof saved.textSize === 'string' && Object.hasOwn(TEXT_SIZES, saved.textSize) ? (saved.textSize as TextSize) : DEFAULT_PREFS.textSize,
    reasoning: flag('reasoning'),
    shortcuts: flag('shortcuts'),
    stayConnected: flag('stayConnected'),
  };
}
