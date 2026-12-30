import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Animated, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { readUsage } from '../../lib/api';
import type { Computer, Usage } from '../../lib/api';
import * as Haptics from '../../lib/haptics';
import { useReducedMotion } from '../../lib/motion';
import { motionTokens, springOf } from '../../lib/motionTokens';
import { radius, type, usePalette } from '../../lib/theme';
import { count, headline, resetsIn } from '../../lib/usage';
import { usePoll } from '../../lib/usePoll';
import { Pressable } from '../Press';
import { Sheet } from '../Sheet';
import { IconButton, Strike } from '../ui';
import { PaneOn } from './shared';

// A bar or the ring fills on the slow expressive spring: it runs a touch past its mark and settles back.
const FILL = springOf(motionTokens.spatial.expressive.slow);
const RING = 30;
const STROKE = 3;

/** A share, 0 to 1, that springs to each new value (or jumps there under reduced motion). */
function useFill(share: number) {
  const reduced = useReducedMotion();
  const [fill] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) return fill.setValue(share);
    const animation = Animated.spring(fill, { toValue: share, ...FILL });
    animation.start();
    return () => animation.stop();
  }, [share, reduced, fill]);
  return fill;
}

const clamp = (share: number) => Math.max(0, Math.min(1, share));

/**
 * A progress ring without SVG: each half of the circle is a clip, and in each a
 * half-ring turns about the centre into view (the right half first, then the left).
 */
function Ring({ share, color, track }: { share: number; color: string; track: string }) {
  const fill = useFill(clamp(share));
  const first = fill.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['0deg', '180deg', '180deg'] });
  const second = fill.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['0deg', '0deg', '180deg'] });
  const ring = [styles.ring, { borderColor: color }];
  return (
    <View style={[styles.ring, { borderColor: track }]}>
      <View style={[styles.half, styles.right]}>
        <Animated.View style={[styles.halfRing, styles.fromLeft, { transformOrigin: 'right center', transform: [{ rotate: first }] }]}>
          <View style={ring} />
        </Animated.View>
      </View>
      <View style={[styles.half, styles.left]}>
        <Animated.View style={[styles.halfRing, styles.fromRight, { transformOrigin: 'left center', transform: [{ rotate: second }] }]}>
          <View style={[ring, styles.shiftLeft]} />
        </Animated.View>
      </View>
    </View>
  );
}

/** A labelled share of a limit, as a track that fills to it. `used` is 0 to 1. */
function Meter({ label, used, detail }: { label: string; used: number; detail?: string }) {
  const palette = usePalette();
  const share = clamp(used);
  const percent = Math.round(share * 100);
  const [width, setWidth] = useState(0);
  const fill = useFill(share);
  return (
    <View accessible accessibilityLabel={`${label}, ${percent}% used${detail ? `, ${detail}` : ''}`} style={styles.meter}>
      <View style={styles.line}>
        <Text style={[type.body, styles.label, { color: palette.ink }]}>{label}</Text>
        <Text style={[type.small, { color: palette.muted }]}>{percent}% used</Text>
      </View>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={[styles.track, { backgroundColor: palette.raised }]}>
        {/* A full-width bar slid in from the left: a transform, so it runs on the native driver. */}
        <Animated.View
          style={[
            styles.filled,
            {
              backgroundColor: percent >= 90 ? palette.proof : palette.accent,
              transform: [{ translateX: fill.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }],
            },
          ]}
        />
      </View>
      {detail ? <Text style={[type.meta, { color: palette.muted }]}>{detail}</Text> : null}
    </View>
  );
}

/**
 * The header's usage ring: how full the open session's context window is (or the
 * fullest plan limit), read from the pane's computer every minute while its tab
 * shows. A tap opens the sheet with every limit, when it resets, and the week's
 * tokens. Give each session its own button (`key` it by session), so a switch
 * reads at once and never shows another session's context.
 */
export function UsageButton({ computer, session }: { computer: Computer; session?: string }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const on = useContext(PaneOn);
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  // Kept with the computer it came from, so switching never shows another's numbers.
  const [seen, setSeen] = useState<{ id: string; usage?: Usage; error?: string } | null>(null);

  const load = useCallback(async () => {
    const { id } = computer;
    setReading(true);
    try {
      setSeen({ id, usage: await readUsage(computer, session) });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const error = /not available/.test(message) ? `Update ${computer.host ?? 'the app'} on ${computer.name} to see usage.` : message;
      // The last reading stays under the error.
      setSeen((last) => ({ id, usage: last?.id === id ? last.usage : undefined, error }));
    } finally {
      setReading(false);
    }
  }, [computer, session]);
  // Plan limits move slowly, and reading them asks each provider; an open sheet reads at once.
  usePoll(load, 60_000, on);

  const { usage, error } = seen?.id === computer.id ? seen : { usage: undefined, error: undefined };
  const share = headline(usage);
  const percent = share == null ? null : Math.round(clamp(share) * 100);
  const color = percent != null && percent >= 90 ? palette.proof : palette.accent;
  const context = usage?.context;
  const card = useMemo(() => [styles.card, { backgroundColor: palette.raised }], [palette.raised]);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={percent == null ? 'Usage' : `Usage, ${percent}% ${context ? 'of the context window' : 'of a plan limit'} used`}
        hitSlop={4}
        pressScale={0.9}
        onPress={() => {
          Haptics.selectionAsync().catch(() => {});
          setOpen(true);
          load().catch(() => {});
        }}
        style={[styles.button, { backgroundColor: palette.raised }]}
      >
        <Ring share={share ?? 0} color={color} track={palette.line} />
        <Text style={[styles.number, { color: palette.ink }]}>{percent == null ? '–' : percent}</Text>
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} style={[styles.sheet, { paddingBottom: insets.bottom + 8, backgroundColor: palette.ground, borderColor: palette.line }]}>
        <View style={styles.line}>
          <View style={styles.label}>
            <Text accessibilityRole="header" style={[type.title, { color: palette.ink }]}>
              Usage
            </Text>
            <Text style={[type.meta, { color: palette.muted }]}>{computer.name}</Text>
          </View>
          <IconButton
            icon="refresh-cw"
            label={reading ? 'Reading usage' : 'Refresh usage'}
            disabled={reading}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              load().catch(() => {});
            }}
          />
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          {error ? <Text style={[type.small, { color: palette.proof }]}>{error}</Text> : null}
          {!usage && !error ? <Text style={[type.small, { color: palette.muted }]}>Reading usage…</Text> : null}
          {context ? (
            <Strike style={card}>
              <Meter label="Context window" used={context.used / context.window} detail={`${count(context.used)} of ${count(context.window)} tokens · ${context.title}`} />
            </Strike>
          ) : null}
          {usage?.plans.map((plan, index) => (
            <Strike key={plan.name} index={index + 1} style={card}>
              <Text accessibilityRole="header" style={[type.title, { color: palette.ink }]}>
                {plan.name}
              </Text>
              {plan.windows.map((window) => (
                <Meter key={window.label} label={window.label} used={window.used} detail={resetsIn(window.resetsAt)} />
              ))}
              {plan.tokens ? (
                <Text style={[type.small, { color: palette.ink }]}>
                  {`Last ${plan.days} days: ${count(plan.tokens.input)} in · ${count(plan.tokens.output)} out · ${count(plan.tokens.cacheRead)} cached`}
                  {plan.cost != null ? ` · $${plan.cost.toFixed(2)}` : ''}
                </Text>
              ) : null}
              {[...(plan.lines ?? []), ...(plan.note ? [plan.note] : [])].map((line) => (
                <Text key={line} style={[type.meta, { color: palette.muted }]}>
                  {line}
                </Text>
              ))}
            </Strike>
          ))}
          {usage && !usage.plans.length ? <Text style={[type.small, { color: palette.muted }]}>This computer has no usage to show yet.</Text> : null}
        </ScrollView>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  button: { height: 44, minWidth: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  number: { position: 'absolute', fontFamily: type.chip.fontFamily, fontSize: 11 },
  ring: { width: RING, height: RING, borderRadius: RING / 2, borderWidth: STROKE },
  // Each clip is half the ring's box; the half-ring inside it is the other half, turned about the centre.
  half: { position: 'absolute', top: -STROKE, width: RING / 2, height: RING, overflow: 'hidden' },
  right: { left: RING / 2 - STROKE },
  left: { left: -STROKE },
  halfRing: { position: 'absolute', top: 0, width: RING / 2, height: RING, overflow: 'hidden' },
  fromLeft: { left: -RING / 2 },
  fromRight: { left: RING / 2 },
  shiftLeft: { marginLeft: -RING / 2 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '85%', borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, paddingHorizontal: 18, gap: 6 },
  content: { paddingVertical: 8, gap: 12 },
  card: { borderRadius: radius.plate, padding: 16, gap: 12 },
  meter: { gap: 6 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  label: { flex: 1 },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  filled: { width: '100%', height: 8, borderRadius: radius.pill },
});
