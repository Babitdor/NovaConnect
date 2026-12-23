import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { readImage } from '../../lib/api';
import type { Computer } from '../../lib/api';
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
  const insets = useSafeAreaInsets();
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
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={[styles.viewer, { backgroundColor: palette.screen }]}>
          <ScrollView
            contentContainerStyle={styles.zoom}
            maximumZoomScale={4}
            minimumZoomScale={1}
            centerContent
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
          >
            {uri ? <Image source={{ uri }} style={styles.full} contentFit="contain" /> : null}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close image"
            onPress={() => setOpen(false)}
            style={[styles.close, { top: insets.top + 8, borderColor: palette.line, backgroundColor: palette.ground }]}
          >
            <Text style={[type.chip, { color: palette.accent }]}>CLOSE</Text>
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  frame: { borderRadius: radius.field, borderWidth: 1, overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  center: { textAlign: 'center' },
  viewer: { flex: 1 },
  zoom: { flexGrow: 1, justifyContent: 'center' },
  full: { width: '100%', height: '100%', minHeight: 300 },
  close: { borderRadius: radius.pill, position: 'absolute', right: 12, minHeight: 44, minWidth: 64, paddingHorizontal: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
