import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';

import { useReducedMotion, useStrike } from '../../lib/motion';
import { fonts, type, usePalette } from '../../lib/theme';

/** What the agent is "doing" while a turn runs; one shows at a time, in turn. */
export const VERBS = [
  'Musing',
  'Working',
  'Dilly-dallying',
  'Pondering',
  'Tinkering',
  'Noodling',
  'Mulling it over',
  'Cooking',
  'Puzzling',
  'Brewing',
  'Scheming',
  'Rummaging',
];
const VERB_MS = 3000;

/** The chat's last row while a turn runs: three pulsing dots and a changing word. */
export function Working({ elapsed }: { elapsed: string }) {
  const palette = usePalette();
  const still = useReducedMotion();
  const [verb, setVerb] = useState(() => Math.floor(Math.random() * VERBS.length));
  const [dots] = useState(() => [0, 1, 2].map(() => new Animated.Value(0)));
  const rise = useStrike('chip'); // it rises in as the turn starts

  useEffect(() => {
    if (still) return;
    const turn = setInterval(() => setVerb((at) => (at + 1) % VERBS.length), VERB_MS);
    const pulse = (dot: Animated.Value) =>
      Animated.sequence([
        Animated.timing(dot, { toValue: 1, duration: 280, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(dot, { toValue: 0, duration: 280, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]);
    const loop = Animated.loop(Animated.sequence([Animated.stagger(140, dots.map(pulse)), Animated.delay(160)]));
    loop.start();
    return () => {
      clearInterval(turn);
      loop.stop();
    };
  }, [still, dots]);

  return (
    <Animated.View style={[styles.row, rise]} accessibilityLabel={`Working${elapsed ? ` for ${elapsed}` : ''}`}>
      <View style={styles.dots}>
        {dots.map((dot, at) => (
          <Animated.View
            key={at}
            style={[
              styles.dot,
              { backgroundColor: palette.accent },
              still
                ? null
                : {
                    opacity: dot.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
                    transform: [
                      { translateY: dot.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) },
                      { scale: dot.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1.15] }) },
                    ],
                  },
            ]}
          />
        ))}
      </View>
      <Text style={[type.small, styles.grow, { color: palette.accent }]}>{still ? 'Working' : VERBS[verb]}…</Text>
      {elapsed ? <Text style={[type.meta, { color: palette.muted, fontFamily: fonts.monoMedium }]}>{elapsed}</Text> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40, paddingHorizontal: 4 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 4, width: 26 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  grow: { flex: 1 },
});
