import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Animated, Modal, PanResponder, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { readImage } from '../../lib/api';
import type { Computer } from '../../lib/api';
import * as Haptics from '../../lib/haptics';
import { BOUNCE, FADE, SLIDE, useReducedMotion } from '../../lib/motion';
import { type, usePalette, radius } from '../../lib/theme';
import { Pressable } from '../Press';

const RETRIES = [2_000, 5_000, 12_000];

/** An image Nova showed or read: fetched on demand, tapped open full screen. */
export function ImageView({
  computer,
  image,
  width,
  height,
  caption,
  thumb = false,
  compact = false,
}: {
  computer: Computer;
  image: string;
  width?: number;
  height?: number;
  caption?: string;
  thumb?: boolean;
  /** A preview card rather than the full width: an image a tool read. */
  compact?: boolean;
}) {
  const palette = usePalette();
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);

  // A saved chat draws its images before the computer answers, so a first read
  // can fail: it tries again a few times, and a tap on a failed one retries.
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    readImage(computer, image)
      .then((data) => live && setUri(data))
      .catch(() => {
        if (!live) return;
        if (attempt < RETRIES.length) timer = setTimeout(() => setAttempt((n) => n + 1), RETRIES[attempt]);
        else setFailed(true);
      });
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [computer, image, attempt]);

  const ratio = width && height ? width / height : 4 / 3;
  const box = thumb
    ? { width: 72, height: 72 }
    : compact
      ? { width: 240, aspectRatio: Math.max(0.75, Math.min(ratio, 2)) }
      : { width: '100%' as const, aspectRatio: Math.max(0.5, Math.min(ratio, 3)) };

  return (
    <View style={thumb ? null : styles.wrap}>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={failed ? `Image${caption ? ` ${caption}` : ''} unavailable. Tap to try again` : caption ? `Image ${caption}. Open full screen` : 'Image. Open full screen'}
        disabled={!uri && !failed}
        onPress={() => {
          if (uri) return setOpen(true);
          setFailed(false);
          setAttempt(0);
        }}
        style={[box, styles.frame, { borderColor: palette.line, backgroundColor: palette.screen }]}
      >
        {uri ? (
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
        ) : failed ? (
          <Text style={[type.meta, styles.center, { color: palette.muted }]}>{'Image unavailable\nTap to try again'}</Text>
        ) : (
          <ActivityIndicator color={palette.accent} />
        )}
      </Pressable>
      {!thumb && caption ? <Text style={[type.meta, { color: palette.muted }]}>{caption}</Text> : null}
      {uri ? <Viewer uri={uri} open={open} onClose={() => setOpen(false)} /> : null}
    </View>
  );
}

const DISMISS_DISTANCE = 110;
const DISMISS_SPEED = 0.9; // px/ms

/**
 * The full-screen image. It opens with a zoom bounce and fades away; dragged up
 * or down (unzoomed) it follows the finger, shrinks and lets the chat show
 * through, and a long or quick enough throw sends it off at the finger's speed.
 */
export function Viewer({ uri, open, onClose }: { uri: string; open: boolean; onClose: () => void }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { height } = useWindowDimensions();
  const [mounted, setMounted] = useState(open);
  const [show] = useState(() => new Animated.Value(0));
  const [drag] = useState(() => new Animated.ValueXY());
  // Zoomed in, a drag pans the image instead.
  const [zoomed, setZoomed] = useState(false);
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    if (!mounted) return;
    if (open) drag.setValue({ x: 0, y: 0 });
    const toValue = open ? 1 : 0;
    const animation = reduced
      ? Animated.timing(show, { toValue, duration: 0, useNativeDriver: true })
      : Animated.spring(show, { toValue, ...(open ? BOUNCE : FADE) });
    animation.start(({ finished }) => {
      if (finished && !open) setMounted(false);
    });
    return () => animation.stop();
  }, [open, mounted, reduced, show, drag]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) => !zoomed && Math.abs(g.dy) > 10 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
        onPanResponderGrant: () => drag.stopAnimation(),
        onPanResponderMove: (_, g) => drag.setValue({ x: g.dx, y: g.dy }),
        onPanResponderRelease: (_, g) => {
          if (Math.abs(g.dy) > DISMISS_DISTANCE || Math.abs(g.vy) > DISMISS_SPEED) {
            Haptics.selectionAsync().catch(() => {});
            const away = Math.sign(g.dy || g.vy) * height;
            if (!reduced) Animated.spring(drag.y, { toValue: away, ...SLIDE, velocity: g.vy * 1000 }).start();
            onClose();
          } else Animated.spring(drag, { toValue: { x: 0, y: 0 }, ...BOUNCE }).start();
        },
        onPanResponderTerminate: () => Animated.spring(drag, { toValue: { x: 0, y: 0 }, ...BOUNCE }).start(),
      }),
    [zoomed, drag, height, reduced, onClose],
  );

  // How far a drag has gone, 0 to 1: the backdrop thins and the image shrinks with it.
  const pulled = drag.y.interpolate({ inputRange: [-height / 2, 0, height / 2], outputRange: [1, 0, 1], extrapolate: 'clamp' });
  const backdrop = Animated.multiply(show, Animated.subtract(1, pulled));
  const scale = Animated.multiply(
    show.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }),
    pulled.interpolate({ inputRange: [0, 1], outputRange: [1, 0.85] }),
  );

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.screen, opacity: backdrop }]} />
      <Animated.View
        {...pan.panHandlers}
        style={[styles.viewer, { opacity: show, transform: [{ translateX: drag.x }, { translateY: drag.y }, { scale }] }]}
      >
        <ScrollView
          contentContainerStyle={styles.zoom}
          maximumZoomScale={4}
          minimumZoomScale={1}
          centerContent
          scrollEventThrottle={16}
          onScroll={(e) => {
            setZoomed((e.nativeEvent.zoomScale ?? 1) > 1.01);
          }}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
        >
          <Image source={{ uri }} style={styles.full} contentFit="contain" />
        </ScrollView>
      </Animated.View>
      <Animated.View style={[styles.close, { top: insets.top + 8, opacity: backdrop }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close image"
          onPress={onClose}
          style={[styles.closeButton, { borderColor: palette.line, backgroundColor: palette.ground }]}
        >
          <Text style={[type.chip, { color: palette.accent }]}>CLOSE</Text>
        </Pressable>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  frame: { borderRadius: radius.field, borderWidth: 1, overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  center: { textAlign: 'center' },
  viewer: { flex: 1 },
  zoom: { flexGrow: 1, justifyContent: 'center' },
  full: { width: '100%', height: '100%', minHeight: 300 },
  close: { position: 'absolute', right: 12 },
  closeButton: { borderRadius: radius.pill, minHeight: 44, minWidth: 64, paddingHorizontal: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
