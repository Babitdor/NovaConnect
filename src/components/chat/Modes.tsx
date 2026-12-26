import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as Haptics from '../../lib/haptics';
import type { Mode } from '../../lib/modes';
import { radius, type, usePalette } from '../../lib/theme';
import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { Pressable } from '../Press';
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

// Each host names its approval choices its own way (NovaDesk: standard, fullAccess).
const APPROVAL_ICONS: Record<string, IconName> = {
  manual: 'hand',
  standard: 'hand',
  acceptEdits: 'code',
  plan: 'file-text',
  auto: 'fast-forward',
  fullAccess: 'fast-forward',
};
export const approvalIcon = (id: unknown): IconName => APPROVAL_ICONS[String(id)] ?? 'shield';

/** The hand button's sheet: how the agent asks before it acts, one choice of the session's `approval` mode. */
export function ApprovalSheet({
  open,
  mode,
  changing,
  error,
  onChange,
  onClose,
}: {
  open: boolean;
  mode?: Mode;
  changing: boolean;
  error: string;
  onChange: (mode: Mode, value: string) => void;
  onClose: () => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <Sheet open={open} onClose={onClose} style={[styles.sheet, { paddingBottom: insets.bottom + 8, backgroundColor: palette.ground, borderColor: palette.line }]}>
      <Text accessibilityRole="header" style={[type.title, { color: palette.ink, textAlign: 'center' }]}>
        Select mode
      </Text>
      <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>{mode?.locked || 'Choose how the agent should work'}</Text>
      {error ? (
        <Text accessibilityRole="alert" style={[type.small, { color: palette.proof }]}>
          {error}
        </Text>
      ) : null}
      <View accessibilityRole="radiogroup" style={[styles.approvals, { backgroundColor: palette.raised }]}>
        {mode?.options?.map((option, index) => {
          const chosen = option.id === mode.value;
          const disabled = changing || !!mode.locked;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityHint={option.detail}
              accessibilityState={{ selected: chosen, disabled }}
              disabled={disabled}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                if (chosen) onClose();
                else onChange(mode, option.id);
              }}
              style={[styles.approval, index ? { borderTopWidth: 1, borderColor: palette.ground } : null]}
            >
              <Icon name={approvalIcon(option.id)} size={24} color={chosen ? palette.accent : palette.ink} />
              <View style={styles.grow}>
                <Text style={[type.body, { color: chosen ? palette.accent : palette.ink }]}>{option.label}</Text>
                {option.detail ? <Text style={[type.small, { color: chosen ? palette.accent : palette.muted }]}>{option.detail}</Text> : null}
              </View>
              {chosen ? <Icon name="check" size={22} color={palette.accent} /> : null}
            </Pressable>
          );
        })}
      </View>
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
  approvals: { borderRadius: radius.card, overflow: 'hidden' },
  approval: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingHorizontal: 16, paddingVertical: 12 },
  grow: { flex: 1, gap: 2 },
});
