/**
 * The modes of a session (Plan, Lite, Code Mode, the agent …) as its computer
 * lists them. The app draws the list as it comes, so NovaCode and NovaDesk can
 * each have their own modes, and add one, without a new app.
 */
export type ModeOption = { id: string; label: string; detail?: string };
export type Mode = {
  id: string;
  label: string;
  detail?: string;
  /** For this session only, or a setting every session on the computer shares. */
  scope: 'session' | 'computer';
  /** A switch, or the id of the chosen option. */
  value: boolean | string;
  options?: ModeOption[];
  /** Why it cannot be changed right now. */
  locked?: string;
};

/** Only entries this app can draw; a computer newer than the app may list others. */
export function drawable(list: unknown): Mode[] {
  if (!Array.isArray(list)) return [];
  return list.filter(
    (m): m is Mode =>
      !!m && typeof m.id === 'string' && typeof m.label === 'string' && (Array.isArray(m.options) ? typeof m.value === 'string' : typeof m.value === 'boolean'),
  );
}

/** The modes that are on: a lit switch, or a choice other than the first (its "off" or default). */
export function activeModes(modes: Mode[]): Mode[] {
  // A strength only tunes the mode above it, so it is not one more mode.
  return modes.filter((m) => m.id !== 'strength' && (m.options ? m.value !== m.options[0]?.id : m.value === true));
}
