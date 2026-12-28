import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { readUsage } from '../../lib/api';
import type { Computer, Usage } from '../../lib/api';
import { radius, type, usePalette } from '../../lib/theme';
import { count, resetsIn } from '../../lib/usage';
import { useHostError } from '../../lib/useHostError';
import { usePoll } from '../../lib/usePoll';
import { ComputerChip, EmptyPane, PaneBar, PaneCard, useTabComputer } from './shared';

/** A labelled share of a limit, as a filled track. `used` is 0 to 1. */
function Meter({ label, used, detail }: { label: string; used: number; detail?: string }) {
  const palette = usePalette();
  const percent = Math.round(Math.max(0, Math.min(1, used)) * 100);
  return (
    <View accessible accessibilityLabel={`${label}, ${percent}% used${detail ? `, ${detail}` : ''}`} style={styles.meter}>
      <View style={styles.line}>
        <Text style={[type.body, styles.label, { color: palette.ink }]}>{label}</Text>
        <Text style={[type.small, { color: palette.muted }]}>{percent}% used</Text>
      </View>
      <View style={[styles.track, { backgroundColor: palette.raised }]}>
        <View style={[styles.filled, { width: `${percent}%`, backgroundColor: percent >= 90 ? palette.proof : palette.accent }]} />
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
            <View style={card}>
              <Meter label="Context window" used={context.used / context.window} detail={`${count(context.used)} of ${count(context.window)} tokens · ${context.title}`} />
            </View>
          ) : null}
          {usage?.plans.map((plan) => (
            <View key={plan.name} style={card}>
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
            </View>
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
  filled: { height: 8, borderRadius: radius.pill },
});
