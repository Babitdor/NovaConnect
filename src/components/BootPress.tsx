import { useEffect, useState } from 'react';
import { Animated, Image, StyleSheet, Text, View } from 'react-native';

import { useReducedMotion } from '../lib/motion';
import { motionTokens, timingOf } from '../lib/motionTokens';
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
    // A one-shot intro nothing interrupts: the bezier fallback of the slow spatial token,
    // whose curve overshoots once, so the emblem lands and settles.
    const animation = Animated.timing(press, { toValue: 1, ...timingOf(motionTokens.spatial.expressive.slow) });
    animation.start();
    return () => animation.stop();
  }, [press, reduced]);

  const coin = {
    opacity: press.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }),
    transform: [
      { translateY: press.interpolate({ inputRange: [0, 1], outputRange: [-14, 0] }) },
      { scale: press.interpolate({ inputRange: [0, 1], outputRange: [1.06, 1] }) },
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
