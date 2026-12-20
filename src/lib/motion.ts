import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated } from 'react-native';

import { motionTokens, springOf } from './motionTokens';
import type { MotionToken } from './motionTokens';
import { usePref } from './prefs';

/**
 * Material 3 Expressive motion (DESIGN.md): spatial springs move things and may
 * rebound a little; effects springs fade and recolour and never overshoot.
 * Everything runs on the native driver, and under reduced motion nothing moves.
 */
export type StrikeSize = 'plate' | 'row' | 'chip';

const { spatial, effects } = motionTokens;
// Bigger things settle slower.
const STRIKE: Record<StrikeSize, MotionToken> = {
  plate: spatial.expressive.default,
  row: spatial.expressive.default,
  chip: spatial.expressive.fast,
};
const STAGGER_MS = 50;

/** Follows a finger or a tap: quick, settles without a visible rebound. */
export const SETTLE = springOf(spatial.standard.fast);
/** Sheets slide without overshoot: a gap must never open behind them. */
export const SLIDE = springOf(spatial.standard.default, { overshootClamping: true });
/** The lit tab's indicator: an expressive, slightly springy slide. */
export const INDICATOR = springOf(spatial.expressive.fast);
export const FADE_FAST = springOf(effects.fast);
export const FADE = springOf(effects.default);

// One app-wide reading of the system setting, shared by every hook.
let reducedNow = false;
const listeners = new Set<() => void>();
AccessibilityInfo.isReduceMotionEnabled()
  .then((value) => {
    reducedNow = value;
    listeners.forEach((listener) => listener());
  })
  .catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
  reducedNow = value;
  listeners.forEach((listener) => listener());
});
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useReducedMotion(): boolean {
  const still = usePref('still'); // this app's own setting
  return useSyncExternalStore(subscribe, () => reducedNow) || still;
}

/**
 * Animated style for one struck element: it rises on a spatial spring while
 * its opacity comes up on an effects spring. Whether it strikes is decided
 * once, when it mounts: ``enabled`` false (an item that was already on screen)
 * or reduced motion draws it settled, and later re-renders never restart it.
 */
export function useStrike(size: StrikeSize, index = 0, enabled = true) {
  const reduced = useReducedMotion();
  const [strikes] = useState(enabled);
  const [move] = useState(() => new Animated.Value(strikes ? 0 : 1));
  const [fade] = useState(() => new Animated.Value(strikes ? 0 : 1));

  useEffect(() => {
    if (!strikes || reduced) {
      move.setValue(1);
      fade.setValue(1);
      return;
    }
    const animation = Animated.sequence([
      Animated.delay(Math.min(index, 12) * STAGGER_MS),
      Animated.parallel([Animated.spring(move, { toValue: 1, ...springOf(STRIKE[size]) }), Animated.spring(fade, { toValue: 1, ...FADE })]),
    ]);
    animation.start();
    return () => animation.stop();
  }, [strikes, reduced, move, fade, size, index]);

  return {
    opacity: fade,
    transform: [
      { translateY: move.interpolate({ inputRange: [0, 1], outputRange: [size === 'chip' ? 8 : 16, 0] }) },
      { scale: move.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
    ],
  };
}

/**
 * A new chat message: opacity only, on the fast effects spring. No slide and
 * no bounce, so a sent message lands in place. Decided once at mount, like
 * useStrike, so a re-render (pending to confirmed) never replays it.
 */
export function useAppear(enabled = true) {
  const reduced = useReducedMotion();
  const [appears] = useState(enabled);
  const [fade] = useState(() => new Animated.Value(appears ? 0 : 1));
  useEffect(() => {
    if (!appears || reduced) {
      fade.setValue(1);
      return;
    }
    const animation = Animated.spring(fade, { toValue: 1, ...FADE_FAST });
    animation.start();
    return () => animation.stop();
  }, [appears, reduced, fade]);
  return { opacity: fade };
}
