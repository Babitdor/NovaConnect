import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Modal, PanResponder, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { PanResponderGestureState, StyleProp, ViewStyle } from 'react-native';

import { SLIDE, useReducedMotion } from '../lib/motion';
import { usePalette } from '../lib/theme';

const DISMISS_DISTANCE = 90;
const DISMISS_SPEED = 0.9; // px/ms

/**
 * The Material 3 sheet: it slides from its edge on a standard spatial spring
 * (clamped: no gap opens behind it), and the scrim is drawn from the sheet's
 * own position, so the two always move in step, under a finger too. A bottom
 * sheet drags by its handle, a left drawer by a sideways swipe. A drag can
 * reverse mid-gesture; on release the finger's speed carries into the spring,
 * whether it settles back or flies away. It stays mounted until the exit has
 * played. `style` carries the sheet's own layout.
 */
export function Sheet({
  open,
  onClose,
  closeLabel = 'Close',
  edge = 'bottom',
  panel = 360,
  style,
  children,
}: {
  open: boolean;
  onClose: () => void;
  closeLabel?: string;
  edge?: 'bottom' | 'left';
  /** The off-screen distance for a left drawer: its width. */
  panel?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const palette = usePalette();
  const reduced = useReducedMotion();
  const { height } = useWindowDimensions();
  const left = edge === 'left';
  const away = left ? -panel : height;
  const [mounted, setMounted] = useState(open);
  const [slide] = useState(() => new Animated.Value(away));
  const [drag] = useState(() => new Animated.Value(0));
  // The release speed of a flick that dismissed the sheet, in px/s, for the exit spring.
  const [fling, setFling] = useState(0);
  // Opening mounts at once (and forgets an old flick); the exit unmounts itself when it has played.
  if (open && !mounted) setMounted(true);
  if (open && fling) setFling(0);

  useEffect(() => {
    if (!mounted) return;
    const toValue = open ? 0 : away;
    drag.setValue(0);
    const velocity = open ? 0 : fling;
    // Reduced motion jumps there at once; the callback still unmounts after an exit.
    const animation = reduced
      ? Animated.timing(slide, { toValue, duration: 0, useNativeDriver: true })
      : Animated.spring(slide, { toValue, ...SLIDE, velocity });
    animation.start(({ finished }) => {
      if (finished && !open) setMounted(false);
    });
    return () => animation.stop();
  }, [open, mounted, reduced, away, slide, drag, fling]);

  const pan = useMemo(() => {
    // Distance and speed toward closing (positive closes), whichever the edge.
    const toward = (g: PanResponderGestureState) => (left ? { d: -g.dx, v: -g.vx } : { d: g.dy, v: g.vy });
    const settle = (v: number) => Animated.spring(drag, { toValue: 0, ...SLIDE, velocity: v * 1000 * (left ? -1 : 1) }).start();
    return PanResponder.create({
      onStartShouldSetPanResponder: () => !left,
      // A drawer is swiped by a clearly sideways move, so its lists still scroll.
      onMoveShouldSetPanResponder: (_, g) => left && g.dx < -10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderMove: (_, g) => {
        const { d } = toward(g);
        drag.setValue(Math.max(0, d) * (left ? -1 : 1));
      },
      onPanResponderRelease: (_, g) => {
        const { d, v } = toward(g);
        if (v > DISMISS_SPEED || (d > DISMISS_DISTANCE && v > -0.2)) {
          // Fold the drag into the slide so the exit starts where the finger let go, at its speed.
          slide.setValue(Math.max(0, d) * (left ? -1 : 1));
          drag.setValue(0);
          setFling(Math.max(v, 0) * 1000 * (left ? -1 : 1));
          onClose();
        } else settle(v);
      },
      onPanResponderTerminate: () => settle(0),
    });
  }, [left, drag, slide, onClose]);

  const position = useMemo(() => Animated.add(slide, drag), [slide, drag]);
  const scrim = useMemo(
    () =>
      position.interpolate(
        left ? { inputRange: [away, 0], outputRange: [0, 1], extrapolate: 'clamp' } : { inputRange: [0, away], outputRange: [1, 0], extrapolate: 'clamp' },
      ),
    [position, left, away],
  );

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: scrim }]}>
        <Pressable accessibilityLabel={closeLabel} onPress={onClose} style={[StyleSheet.absoluteFill, styles.scrim]} />
      </Animated.View>
      <Animated.View {...(left ? pan.panHandlers : null)} style={[style, { transform: [left ? { translateX: position } : { translateY: position }] }]}>
        {edge === 'bottom' ? (
          <View {...pan.panHandlers} accessibilityElementsHidden importantForAccessibility="no" style={styles.grab}>
            <View style={[styles.bar, { backgroundColor: palette.line }]} />
          </View>
        ) : null}
        {children}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  grab: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 40 },
  bar: { width: 36, height: 3 },
});
