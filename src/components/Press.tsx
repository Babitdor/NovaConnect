import { useCallback, useMemo, useState } from 'react';
import { Animated, Pressable as NativePressable, StyleSheet } from 'react-native';
import type { GestureResponderEvent, PressableProps } from 'react-native';

import { FADE_FAST, useReducedMotion } from '../lib/motion';
import { motionTokens, springOf } from '../lib/motionTokens';

const AnimatedPressable = Animated.createAnimatedComponent(NativePressable);
const PRESS = springOf(motionTokens.spatial.expressive.fast);
const DIM = 0.9;

/**
 * Drop-in Pressable with Material 3 press feedback: the control shrinks under
 * the finger on the fast spatial spring (and rebounds a touch on release)
 * while it dims on the fast effects spring. A release mid-press reverses from
 * wherever it is. `pressScale` is smaller for small controls. The style may
 * still be a function of `{ pressed }`.
 */
export function Pressable({ pressScale = 0.97, style, onPressIn, onPressOut, ...rest }: PressableProps & { pressScale?: number }) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const [opacity] = useState(() => new Animated.Value(1));
  const [pressed, setPressed] = useState(false);

  const to = useCallback(
    (down: boolean) => {
      if (reduced) return;
      Animated.parallel([
        Animated.spring(scale, { toValue: down ? pressScale : 1, ...PRESS }),
        Animated.spring(opacity, { toValue: down ? DIM : 1, ...FADE_FAST }),
      ]).start();
    },
    [reduced, scale, opacity, pressScale],
  );

  const own = typeof style === 'function' ? style({ pressed, hovered: false }) : style;
  // A control's own opacity (disabled, pressed) is kept: the dip multiplies it.
  const base = Number(StyleSheet.flatten(own)?.opacity ?? 1);
  const shown = useMemo(() => (base === 1 ? opacity : Animated.multiply(opacity, base)), [opacity, base]);

  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(event: GestureResponderEvent) => {
        setPressed(true);
        to(true);
        onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        setPressed(false);
        to(false);
        onPressOut?.(event);
      }}
      style={[own, { opacity: shown, transform: [{ scale }] }]}
    />
  );
}
