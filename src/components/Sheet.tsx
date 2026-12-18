import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Modal, PanResponder, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { SLIDE, useReducedMotion } from '../lib/motion';
import { usePalette } from '../lib/theme';

/**
 * The iOS sheet: the scrim fades, the sheet springs up from the edge, and a
 * bottom sheet can be dragged down by its handle and flicked away. It stays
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
  const away = edge === 'left' ? -panel : height;
  const [mounted, setMounted] = useState(open);
  const [slide] = useState(() => new Animated.Value(away));
  const [drag] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(0));
  // Opening mounts at once; the exit unmounts itself when it has played.
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    if (!mounted) return;
    const target = open ? 1 : 0;
    drag.setValue(0);
    Animated.parallel([
      reduced
        ? Animated.timing(slide, { toValue: open ? 0 : away, duration: 0, useNativeDriver: true })
        : Animated.spring(slide, { toValue: open ? 0 : away, ...SLIDE }),
      Animated.timing(fade, { toValue: target, duration: reduced ? 0 : 220, useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (finished && !open) setMounted(false);
    });
  }, [open, mounted, reduced, away, slide, drag, fade]);

  const handle = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_, g) => {
          if (g.dy > 90 || g.vy > 0.9) {
            // Carry the flick on: the drag is folded into the slide so the exit starts where the finger left it.
            slide.setValue(g.dy);
            drag.setValue(0);
            onClose();
          } else {
            Animated.spring(drag, { toValue: 0, ...SLIDE }).start();
          }
        },
        onPanResponderTerminate: () => Animated.spring(drag, { toValue: 0, ...SLIDE }).start(),
      }),
    [drag, slide, onClose],
  );

  const move = edge === 'left' ? { translateX: slide } : { translateY: Animated.add(slide, drag) };
  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: fade }]}>
        <Pressable accessibilityLabel={closeLabel} onPress={onClose} style={[StyleSheet.absoluteFill, styles.scrim]} />
      </Animated.View>
      <Animated.View style={[style, { transform: [move] }]}>
        {edge === 'bottom' ? (
          <View {...handle.panHandlers} accessibilityElementsHidden importantForAccessibility="no" style={styles.grab}>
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
