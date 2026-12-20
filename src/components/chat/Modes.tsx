import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Mode } from '../../lib/modes';
import { radius, type, usePalette } from '../../lib/theme';
import { Sheet } from '../Sheet';
import { Choices, Rule, SwitchRow } from '../ui';

const GROUPS = [
  { scope: 'session', title: 'This session' },
  { scope: 'computer', title: 'Every session on this computer' },
] as const;

/** Everything behind the composer's Modes pill: a switch or a row of choices per mode. */
export function ModesSheet({
  open,
  modes,
  changing,
  error,
  onChange,
  onClose,
}: {
  open: boolean;
  modes: Mode[];
  /** The mode being changed on the computer right now. */
  changing: string;
  error: string;
  onChange: (mode: Mode, value: boolean | string) => void;
  onClose: () => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <Sheet open={open} onClose={onClose} style={[styles.sheet, { paddingBottom: insets.bottom + 8, backgroundColor: palette.ground, borderColor: palette.line }]}>
      <Text accessibilityRole="header" style={[type.title, { color: palette.ink }]}>
        Modes
      </Text>
      {error ? (
        <Text accessibilityRole="alert" style={[type.small, { color: palette.proof }]}>
          {error}
        </Text>
      ) : null}
      <ScrollView showsVerticalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.list}>
        {GROUPS.map(({ scope, title }) => {
          const group = modes.filter((mode) => mode.scope === scope);
          return group.length ? (
            <View key={scope} style={styles.group}>
              <Text accessibilityRole="header" style={[type.chip, { color: palette.accent }]}>
                {title.toUpperCase()}
              </Text>
              {group.map((mode, index) => (
                <View key={mode.id} style={styles.group}>
                  {index ? <Rule /> : null}
                  <ModeRow mode={mode} disabled={!!changing} onChange={(value) => onChange(mode, value)} />
                </View>
              ))}
            </View>
          ) : null;
        })}
      </ScrollView>
    </Sheet>
  );
}

function ModeRow({ mode, disabled, onChange }: { mode: Mode; disabled: boolean; onChange: (value: boolean | string) => void }) {
  const palette = usePalette();
  const chosen = mode.options?.find((option) => option.id === mode.value);
  if (!mode.options) {
    return <SwitchRow label={mode.label} caption={mode.locked || mode.detail} value={mode.value === true} disabled={disabled || !!mode.locked} onChange={onChange} />;
  }
  return (
    <View style={styles.choice}>
      <Text style={[type.small, { color: palette.ink }]}>{mode.label}</Text>
      <Text style={[type.meta, { color: palette.muted }]}>{mode.locked || chosen?.detail || mode.detail}</Text>
      <Choices label={mode.label} options={mode.options} value={String(mode.value)} disabled={disabled || !!mode.locked} onChange={onChange} />
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '85%', borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, paddingHorizontal: 18, gap: 12 },
  scroll: { flexShrink: 1 },
  list: { gap: 22, paddingBottom: 16 },
  group: { gap: 10 },
  choice: { gap: 6 },
});
