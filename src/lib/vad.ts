/**
 * Hands-free listening for a call: from the recorder's level readings (dB, about
 * -160 to 0), when you have started talking and when you have stopped.
 *
 * The room's noise is the quiet end of the last few seconds (a low percentile), so it
 * keeps learning: a first sample taken while you were already talking corrects itself
 * at your first pause. Speech starts well above that noise; it ends when the level
 * falls back below both the noise and a fraction of how loudly you spoke, so a loud
 * talker in a noisy room still ends their turn.
 */
export type Vad = { recent: number[]; speaking: boolean; peak: number; spokeMs: number; quietMs: number; totalMs: number };

export const CALIBRATE_MS = 400;
export const SILENCE_MS = 700; // this long quiet after speech ends your turn
export const MIN_SPEECH_MS = 300; // shorter than this is a cough, not a turn
export const MAX_TURN_MS = 20_000; // a turn that never goes quiet is sent anyway
const WINDOW = 30; // readings kept for the room's noise, about 3 s
const START_ABOVE_DB = 12;
const END_ABOVE_DB = 8; // lower than the start: a word's tail does not reopen the turn
const BELOW_PEAK_DB = 15; // quiet is also this far under how loud you were (phones raise the
// background level when you stop: automatic gain, so the noise line alone never gets crossed)
const PEAK_DECAY_DB_PER_S = 3; // a single loud burst does not set the bar for the whole turn
const FLOOR_DB = -48; // never treat anything quieter than this as speech

export const startVad = (): Vad => ({ recent: [], speaking: false, peak: -160, spokeMs: 0, quietMs: 0, totalMs: 0 });

export type Step = { vad: Vad; /** the turn is over */ done: boolean; /** and it held speech worth sending */ spoke: boolean };

const quietEnd = (readings: number[]) => [...readings].sort((a, b) => a - b)[Math.floor((readings.length - 1) * 0.2)];

export function stepVad(v: Vad, db: number, ms: number): Step {
  const totalMs = v.totalMs + ms;
  const recent = [...v.recent.slice(-(WINDOW - 1)), db];
  if (totalMs <= CALIBRATE_MS) return { vad: { ...v, totalMs, recent }, done: false, spoke: false };
  const noise = quietEnd(recent);
  const loud = v.speaking
    ? db > Math.max(noise + END_ABOVE_DB, v.peak - BELOW_PEAK_DB, FLOOR_DB - 3)
    : db > Math.max(noise + START_ABOVE_DB, FLOOR_DB);
  const next: Vad = loud
    ? { recent, totalMs, speaking: true, peak: Math.max(v.peak - (PEAK_DECAY_DB_PER_S * ms) / 1000, db), spokeMs: v.spokeMs + ms, quietMs: 0 }
    : { ...v, recent, totalMs, peak: v.speaking ? v.peak - (PEAK_DECAY_DB_PER_S * ms) / 1000 : v.peak, quietMs: v.speaking ? v.quietMs + ms : 0 };
  const spoke = next.spokeMs >= MIN_SPEECH_MS;
  const done = (next.speaking && next.quietMs >= SILENCE_MS) || totalMs >= MAX_TURN_MS;
  return { vad: next, done, spoke };
}
