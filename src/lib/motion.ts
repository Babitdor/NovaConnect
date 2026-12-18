import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated } from 'react-native';

/**
 * One motion verb (DESIGN.md): strike and settle, now on iOS-style springs. A
 * thing lands, rebounds once, a little, and is still. Big things settle slower
 * than small ones; under reduced motion nothing moves at all.
 */
export type StrikeSize = 'plate' | 'row' | 'chip';

// Damping ratio ~0.75: one tiny rebound. Bigger things are softer.
const SPRINGS: Record<StrikeSize, { stiffness: number; damping: number }> = {
  plate: { stiffness: 170, damping: 20 },
  row: { stiffness: 240, damping: 23 },
  chip: { stiffness: 340, damping: 27 },
};
const STAGGER_MS = 50;
/** The standard spring for things that follow a finger or a tap: quick, no bounce. */
export const SETTLE = { stiffness: 320, damping: 32, mass: 1, useNativeDriver: true } as const;
/** Sheets and indicators slide without overshoot: a gap must never open behind them. */
export const SLIDE = { ...SETTLE, overshootClamping: true } as const;

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((value) => live && setReduced(value));
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      live = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

/**
 * Animated style for one struck element. Whether it strikes is decided once,
 * when it mounts: ``enabled`` false (an item that was already on screen) or
 * reduced motion draws it settled, and later re-renders never restart it.
 */
export function useStrike(size: StrikeSize, index = 0, enabled = true) {
  const reduced = useReducedMotion();
  const [strikes] = useState(enabled);
  const [progress] = useState(() => new Animated.Value(strikes ? 0 : 1));

  useEffect(() => {
    if (!strikes || reduced) {
      progress.setValue(1);
      return;
    }
    const animation = Animated.sequence([
      Animated.delay(Math.min(index, 12) * STAGGER_MS),
      Animated.spring(progress, { toValue: 1, ...SPRINGS[size], mass: 1, useNativeDriver: true }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [strikes, reduced, progress, size, index]);

  return {
    opacity: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }),
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [size === 'chip' ? 8 : 16, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
    ],
  };
}
