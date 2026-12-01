import { useEffect, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, Text, View } from 'react-native';

import { useReducedMotion } from '../lib/motion';
import { type, usePalette } from '../lib/theme';
import { LiveDot } from './ui';

export type Milestone = { label: string; state: 'pending' | 'done' | 'fault' };

/**
 * The boot press (DESIGN.md): the emblem struck large above the wordmark, and
 * the real milestones stated as they happen. It is the plate's own ground, so
 * it is a designed surface in both themes.
 */
export function BootPress({ milestones, detail }: { milestones: Milestone[]; detail?: string }) {
  const palette = usePalette();
  const reduced = useReducedMotion();
  const [press] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced) {
      press.setValue(1);
      return;
    }
    const animation = Animated.timing(press, {
      toValue: 1,
      duration: 900, // the biggest thing on screen presses slowest
      easing: Easing.bezier(0.7, 0, 0.84, 0),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [press, reduced]);

  const coin = {
    opacity: press.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] }),
    transform: [
      { translateY: press.interpolate({ inputRange: [0, 0.7, 1], outputRange: [-14, 2, 0] }) },
      { scale: press.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1.06, 0.99, 1] }) },
    ],
  };

  return (
    <View style={[styles.screen, { backgroundColor: palette.ground }]} accessibilityLabel="NovaConnect is starting">
      <Animated.View style={coin}>
        <Image source={require('../../assets/emblem.png')} style={styles.emblem} accessibilityIgnoresInvertColors />
      </Animated.View>
      <Text style={[type.headline, { color: palette.accent }]}>NovaConnect</Text>
      <View style={styles.list}>
        {milestones.map((step) => (
          <View key={step.label} style={styles.step}>
            <LiveDot state={step.state === 'done' ? 'live' : step.state === 'fault' ? 'fault' : 'idle'} />
            <Text style={[type.meta, { color: step.state === 'fault' ? palette.proof : palette.muted }]}>
              {step.label}
            </Text>
          </View>
        ))}
      </View>
      {detail ? <Text style={[type.small, styles.detail, { color: palette.proof }]}>{detail}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 18 },
  emblem: { width: 168, height: 168 },
  list: { gap: 6, minWidth: 200 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  detail: { textAlign: 'center' },
});
