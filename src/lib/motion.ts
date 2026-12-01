import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';

/**
 * One motion verb (DESIGN.md): strike and settle. A thing presses down fast,
 * rebounds once, a little, and is still. Big things press slower than small
 * ones; nothing floats; under reduced motion nothing moves at all.
 */
export type StrikeSize = 'plate' | 'row' | 'chip';

const PRESS_MS: Record<StrikeSize, number> = { plate: 600, row: 400, chip: 320 };
const STAGGER_MS = 50;
// The page's strike curve, cubic-bezier(.7, 0, .84, 0): a press that accelerates in.
const PRESS = Easing.bezier(0.7, 0, 0.84, 0);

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
      Animated.timing(progress, {
        toValue: 1,
        duration: PRESS_MS[size],
        easing: PRESS,
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [strikes, reduced, progress, size, index]);

  return {
    opacity: progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0, 1, 1] }),
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [-6, 1, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1.01, 1, 1] }) },
    ],
  };
}
