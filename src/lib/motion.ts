import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, Easing, LayoutAnimation } from 'react-native';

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
/** A sheet leaving slides without overshoot: it is going away, nothing to settle. */
export const SLIDE = springOf(spatial.standard.default, { overshootClamping: true });
/** Arriving and settling back under a finger: a small Material rebound (about 1.5%). */
export const BOUNCE = springOf(spatial.expressive.default);
/** The lit tab's indicator: an expressive, slightly springy slide. */
export const INDICATOR = springOf(spatial.expressive.fast);
/** A selected control lands: a quick dip, then a visible rebound past full size. */
export const POP = springOf(spatial.expressive.fast);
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
 * A scale that pops each time `on` turns true: it dips and springs back past
 * full size on the fast expressive spring. Never on mount, so a control that
 * starts selected sits still.
 */
export function usePop(on: boolean) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const [was, setWas] = useState(on);
  const [turnedOn, setTurnedOn] = useState(0);
  if (on !== was) {
    setWas(on);
    if (on) setTurnedOn((n) => n + 1);
  }
  useEffect(() => {
    if (!turnedOn || reduced) return;
    scale.setValue(0.8);
    const animation = Animated.spring(scale, { toValue: 1, ...POP });
    animation.start();
    return () => animation.stop();
  }, [turnedOn, reduced, scale]);
  return { transform: [{ scale }] };
}

/**
 * A new chat message, decided once at mount like useStrike, so a re-render
 * (pending to confirmed) never replays it. With no `from` it only fades in on
 * the fast effects spring. A sent message grows out of the send button (`from`
 * 'right bottom'); a reply unfurls from where the working dots were ('left top').
 */
export function useAppear(enabled = true, from?: 'right bottom' | 'left top') {
  const reduced = useReducedMotion();
  const [appears] = useState(enabled);
  const [fade] = useState(() => new Animated.Value(appears ? 0 : 1));
  const [grow] = useState(() => new Animated.Value(appears && from ? 0 : 1));
  useEffect(() => {
    if (!appears || reduced) {
      fade.setValue(1);
      grow.setValue(1);
      return;
    }
    const animation = Animated.parallel([Animated.spring(fade, { toValue: 1, ...FADE_FAST }), Animated.spring(grow, { toValue: 1, ...BOUNCE })]);
    animation.start();
    return () => animation.stop();
  }, [appears, reduced, fade, grow]);
  if (!from) return { opacity: fade };
  const sent = from === 'right bottom';
  return {
    opacity: fade,
    transformOrigin: from,
    transform: [
      { translateY: grow.interpolate({ inputRange: [0, 1], outputRange: [sent ? 28 : -6, 0] }) },
      { scale: grow.interpolate({ inputRange: [0, 1], outputRange: [sent ? 0.8 : 0.94, 1] }) },
    ],
  };
}

/**
 * A value that springs to `to` each time it changes; under reduced motion it
 * jumps. `from` is where it starts on mount (it springs on from there), so a
 * control can grow in as it appears.
 */
export function useSpringTo(to: number, config: Omit<Animated.SpringAnimationConfig, 'toValue'> = BOUNCE, from = to) {
  const reduced = useReducedMotion();
  const [value] = useState(() => new Animated.Value(reduced ? to : from));
  useEffect(() => {
    if (reduced) {
      value.setValue(to);
      return;
    }
    const animation = Animated.spring(value, { ...config, toValue: to });
    animation.start();
    return () => animation.stop();
  }, [to, reduced, value, config]);
  return value;
}

/** A sideways shake each time `on` turns true (a connection dropping). Never on mount. */
export function useShake(on: boolean) {
  const reduced = useReducedMotion();
  const [x] = useState(() => new Animated.Value(0));
  const [was, setWas] = useState(on);
  const [turnedOn, setTurnedOn] = useState(0);
  if (on !== was) {
    setWas(on);
    if (on) setTurnedOn((n) => n + 1);
  }
  useEffect(() => {
    if (!turnedOn || reduced) return;
    const step = (toValue: number) => Animated.timing(x, { toValue, duration: 55, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    const animation = Animated.sequence([step(-7), step(7), step(-5), step(5), step(-2), step(0)]);
    animation.start();
    return () => animation.stop();
  }, [turnedOn, reduced, x]);
  return { transform: [{ translateX: x }] };
}

/** A slow, gentle bob for an empty state; it stops when the content arrives and the view goes. */
export function useFloat() {
  const reduced = useReducedMotion();
  const [y] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) return;
    const half = (toValue: number) => Animated.timing(y, { toValue, duration: 1700, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    const animation = Animated.loop(Animated.sequence([half(-5), half(0)]));
    animation.start();
    return () => {
      animation.stop();
      y.setValue(0);
    };
  }, [reduced, y]);
  return { transform: [{ translateY: y }] };
}

/**
 * The next layout change (a row unfolding, a card folding to a chip) eases to
 * its new size instead of snapping. Call it just before the state change.
 */
export function easeNextLayout(reduced: boolean) {
  if (!reduced) LayoutAnimation.configureNext(LayoutAnimation.create(220, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
}
