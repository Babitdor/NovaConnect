import { useCallback, useState } from 'react';
import { Animated, Pressable as NativePressable } from 'react-native';
import type { GestureResponderEvent, PressableProps } from 'react-native';

import { SETTLE, useReducedMotion } from '../lib/motion';

const AnimatedPressable = Animated.createAnimatedComponent(NativePressable);

/**
 * Drop-in Pressable with the iOS press: the control shrinks under the finger on
 * a spring and returns on release. `pressScale` is smaller for small controls.
 * The style may still be a function of `{ pressed }`.
 */
export function Pressable({ pressScale = 0.97, style, onPressIn, onPressOut, ...rest }: PressableProps & { pressScale?: number }) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const [pressed, setPressed] = useState(false);

  const to = useCallback(
    (value: number) => {
      if (reduced) return;
      Animated.spring(scale, { toValue: value, ...SETTLE }).start();
    },
    [reduced, scale],
  );

  return (
    <AnimatedPressable
      {...rest}
      onPressIn={(event: GestureResponderEvent) => {
        setPressed(true);
        to(pressScale);
        onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        setPressed(false);
        to(1);
        onPressOut?.(event);
      }}
      style={[typeof style === 'function' ? style({ pressed, hovered: false }) : style, { transform: [{ scale }] }]}
    />
  );
}
