import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Modal, PanResponder, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { PanResponderGestureState, PanResponderCallbacks, StyleProp, ViewStyle } from 'react-native';

import * as Haptics from '../lib/haptics';
import { BOUNCE, SLIDE, useReducedMotion } from '../lib/motion';
import { usePalette } from '../lib/theme';

const DISMISS_DISTANCE = 90;
const DISMISS_SPEED = 0.9; // px/ms
/** The most a sheet stretches when pulled past open. */
const STRETCH = 48;
/** How far the sheet's own surface runs on past its edge, so a rebound never shows a gap. */
const BACKING = 120;

/** A pull past open: the sheet gives a little, harder the further, up to STRETCH. */
export const rubber = (distance: number) => STRETCH * (1 - 1 / ((distance / STRETCH) * 0.55 + 1));

/**
 * The Material 3 sheet. It arrives on an expressive spring with a small
 * rebound, and its surface runs on past its edge, so the rebound never opens a
 * gap. The scrim is drawn from the sheet's own position, so the two always
 * move in step, under a finger too.
 *
 * It drags from anywhere: a bottom sheet by a clear vertical move (a list in it
 * still scrolls), a left drawer by a clearly sideways one. Pulled past open it
 * stretches like rubber. Crossing the point where letting go would close it
 * gives a light tap. On release the finger's speed carries into the spring,
 * whether it settles back (with the same rebound) or flies away. It stays
 * mounted until the exit has played. `style` carries the sheet's own layout.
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
    // Reduced motion jumps there at once; the callback still unmounts after an exit.
    const animation = reduced
      ? Animated.timing(slide, { toValue, duration: 0, useNativeDriver: true })
      : open
        ? Animated.spring(slide, { toValue, ...BOUNCE })
        : Animated.spring(slide, { toValue, ...SLIDE, velocity: fling });
    animation.start(({ finished }) => {
      if (finished && !open) setMounted(false);
    });
    return () => animation.stop();
  }, [open, mounted, reduced, away, slide, drag, fling]);

  const [sheetPan, handlePan] = useMemo(() => {
    const sign = left ? -1 : 1;
    // Distance and speed toward closing (positive closes), whichever the edge.
    const toward = (g: PanResponderGestureState) => (left ? { d: -g.dx, v: -g.vx } : { d: g.dy, v: g.vy });
    const settle = (v: number) =>
      Animated.spring(drag, { toValue: 0, ...(reduced ? SLIDE : BOUNCE), velocity: v * 1000 * sign }).start();
    // Where a drag that caught the sheet mid-rebound began, and whether it is past the close point.
    const gesture = { start: 0, past: false };
    const callbacks: PanResponderCallbacks = {
      onPanResponderGrant: () => {
        gesture.past = false;
        drag.stopAnimation((value) => {
          gesture.start = value * sign;
        });
      },
      onPanResponderMove: (_, g) => {
        const d = gesture.start + toward(g).d;
        drag.setValue((d >= 0 ? d : -rubber(-d)) * sign);
        if (d > DISMISS_DISTANCE !== gesture.past) {
          gesture.past = !gesture.past;
          if (gesture.past) Haptics.selectionAsync().catch(() => {});
        }
      },
      onPanResponderRelease: (_, g) => {
        const { d: moved, v } = toward(g);
        const d = gesture.start + moved;
        if (v > DISMISS_SPEED || (d > DISMISS_DISTANCE && v > -0.2)) {
          // Fold the drag into the slide so the exit starts where the finger let go, at its speed.
          slide.setValue(Math.max(0, d) * sign);
          drag.setValue(0);
          setFling(Math.max(v, 0) * 1000 * sign);
          onClose();
        } else settle(v);
      },
      onPanResponderTerminate: () => settle(0),
    };
    return [
      // The whole sheet: only a clear move toward its edge's axis, so taps and lists inside still work.
      PanResponder.create({
        ...callbacks,
        onMoveShouldSetPanResponder: (_, g) =>
          left ? g.dx < -10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5 : Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
      }),
      // The handle takes a touch at once.
      PanResponder.create({ ...callbacks, onStartShouldSetPanResponder: () => true }),
    ];
  }, [left, reduced, drag, slide, onClose]);

  const position = useMemo(() => Animated.add(slide, drag), [slide, drag]);
  const scrim = useMemo(
    () =>
      position.interpolate(
        left ? { inputRange: [away, 0], outputRange: [0, 1], extrapolate: 'clamp' } : { inputRange: [0, away], outputRange: [1, 0], extrapolate: 'clamp' },
      ),
    [position, left, away],
  );
  const surface = StyleSheet.flatten(style)?.backgroundColor;

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: scrim }]}>
        <Pressable accessibilityLabel={closeLabel} onPress={onClose} style={[StyleSheet.absoluteFill, styles.scrim]} />
      </Animated.View>
      <Animated.View {...sheetPan.panHandlers} style={[style, { transform: [left ? { translateX: position } : { translateY: position }] }]}>
        <View pointerEvents="none" style={[left ? styles.backingLeft : styles.backingBottom, { backgroundColor: surface }]} />
        {edge === 'bottom' ? (
          <View {...handlePan.panHandlers} accessibilityElementsHidden importantForAccessibility="no" style={styles.grab}>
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
  backingBottom: { position: 'absolute', left: 0, right: 0, top: '100%', height: BACKING },
  backingLeft: { position: 'absolute', top: 0, bottom: 0, right: '100%', width: BACKING },
});
