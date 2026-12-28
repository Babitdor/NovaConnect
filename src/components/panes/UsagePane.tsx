import { useCallback, useEffect, useState } from 'react';
import { Animated, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { readUsage } from '../../lib/api';
import type { Computer, Usage } from '../../lib/api';
import { motionTokens, springOf } from '../../lib/motionTokens';
import { useReducedMotion } from '../../lib/motion';
import { radius, type, usePalette } from '../../lib/theme';
import { count, resetsIn } from '../../lib/usage';
import { useHostError } from '../../lib/useHostError';
import { usePoll } from '../../lib/usePoll';
import { Strike } from '../ui';
import { ComputerChip, EmptyPane, PaneBar, PaneCard, useTabComputer } from './shared';

// A bar fills on the slow expressive spring: it runs a touch past its mark and settles back.
const FILL = springOf(motionTokens.spatial.expressive.slow);

/** A labelled share of a limit, as a track that fills to it. `used` is 0 to 1. */
function Meter({ label, used, detail }: { label: string; used: number; detail?: string }) {
  const palette = usePalette();
  const reduced = useReducedMotion();
  const share = Math.max(0, Math.min(1, used));
  const percent = Math.round(share * 100);
  const [width, setWidth] = useState(0);
  const [fill] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) return fill.setValue(share);
    const animation = Animated.spring(fill, { toValue: share, ...FILL });
    animation.start();
    return () => animation.stop();
  }, [share, reduced, fill]);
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

/** What is left on each plan the chosen computer can read. */
export function UsagePane({ computers, on }: { computers: Computer[]; on: boolean }) {
  const palette = usePalette();
  const { computer, choose } = useTabComputer('usage', computers);
  const { fail } = useHostError();
  // Kept with the computer it came from, so switching never shows another's numbers.
  const [seen, setSeen] = useState<{ id: string; usage?: Usage; error?: string } | null>(null);
  const [pulling, setPulling] = useState(false);

  const load = useCallback(async () => {
    if (!computer) return;
    const { id } = computer;
    try {
      const usage = await readUsage(computer);
      setSeen({ id, usage });
    } catch (err) {
      fail(err);
      const message = err instanceof Error ? err.message : String(err);
      const error = /not available/.test(message) ? `Update ${computer.host ?? 'the app'} on ${computer.name} to see usage.` : message;
      // The last reading stays on screen under the error.
      setSeen((last) => ({ id, usage: last?.id === id ? last.usage : undefined, error }));
    }
  }, [computer, fail]);
  // Plan limits move slowly, and reading them asks each provider.
  usePoll(load, 60_000, on && !!computer);

  if (!computer) return <EmptyPane title="Nothing to measure yet." body="Pair a computer to see what is left on its plans." />;

  const { usage, error } = seen?.id === computer.id ? seen : { usage: undefined, error: undefined };
  const context = usage?.context;
  const card = [styles.card, { backgroundColor: palette.raised }];

  return (
    <View style={styles.fill}>
      <PaneBar title="Usage">
        <ComputerChip computer={computer} computers={computers} onChoose={choose} />
      </PaneBar>
      <PaneCard>
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={pulling}
              onRefresh={() => {
                setPulling(true);
                load().finally(() => setPulling(false));
              }}
              tintColor={palette.accent}
              colors={[palette.accent]}
            />
          }
        >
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
      </PaneCard>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 14, gap: 12 },
  card: { borderRadius: radius.plate, padding: 16, gap: 12 },
  meter: { gap: 6 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  label: { flex: 1 },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  filled: { width: '100%', height: 8, borderRadius: radius.pill },
});
