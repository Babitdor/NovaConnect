import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { Icon } from './Icon';
import type { IconName } from './Icon';
import { useStrike } from '../lib/motion';
import type { StrikeSize } from '../lib/motion';
import { radius, type, usePalette } from '../lib/theme';
import { Pressable } from './Press';

/**
 * The phosphor building blocks in the rounded layout: pills and circles on
 * phosphor ground. Depth is a hairline or a raised tint, never blur or shadow.
 */

export function Plate({
  children,
  strike = true,
  index = 0,
  style,
}: {
  children: ReactNode;
  strike?: boolean;
  index?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  const motion = useStrike('plate', index, strike);
  return (
    <Animated.View
      style={[styles.plate, { backgroundColor: palette.panel, borderColor: palette.line }, motion, style]}
    >
      {children}
    </Animated.View>
  );
}

/** A die header: the die number in cyan mono, the title engraved in serif. */
export function DieHeader({ die, title, caption }: { die: string; title: string; caption?: string }) {
  const palette = usePalette();
  return (
    <View style={styles.die} accessibilityRole="header">
      <Text style={[type.chip, { color: palette.accent }]}>{`DIE ${die}`}</Text>
      <Text style={[type.title, { color: palette.ink }]}>{title}</Text>
      {caption ? <Text style={[type.meta, { color: palette.muted }]}>{caption}</Text> : null}
    </View>
  );
}

/** The assay mark: a punched chip naming the evidence or the state. */
export function Chip({
  label,
  tone = 'accent',
  size = 'chip',
  strike = false,
}: {
  label: string;
  tone?: 'accent' | 'live' | 'proof' | 'muted';
  size?: StrikeSize;
  strike?: boolean;
}) {
  const palette = usePalette();
  const color = palette[tone];
  const motion = useStrike(size, 0, strike);
  return (
    <Animated.View style={[styles.chip, { borderColor: color }, motion]}>
      <Text style={[type.chip, { color }]}>{label.toUpperCase()}</Text>
    </Animated.View>
  );
}

/** The live dot: mint while connected, red on a fault, a hairline when idle. */
export function LiveDot({ state }: { state: 'live' | 'idle' | 'fault' }) {
  const palette = usePalette();
  const color = state === 'live' ? palette.live : state === 'fault' ? palette.proof : palette.line;
  return <View style={[styles.dot, { backgroundColor: color }]} accessibilityElementsHidden />;
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled = false,
  busy = false,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'ghost' | 'danger';
  disabled?: boolean;
  busy?: boolean;
  accessibilityLabel?: string;
}) {
  const palette = usePalette();
  const off = disabled && !busy;
  // Disabled reads as an empty die: a hairline outline and muted text, not a faded fill.
  const primary = kind === 'primary' && !off;
  const color = off ? palette.muted : kind === 'danger' ? palette.proof : primary ? palette.ground : palette.accent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [
        styles.button,
        primary
          ? { backgroundColor: palette.accent }
          : { borderWidth: 1, borderColor: kind === 'danger' && !off ? palette.proof : palette.line },
        { opacity: pressed ? 0.85 : 1 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <Text style={[type.small, { color, fontFamily: type.chip.fontFamily }]}>{label}</Text>
      )}
    </Pressable>
  );
}

/** A 44px header control (DESIGN.md: icon controls keep a 44px hit area). */
export function HeaderButton({ label, onPress, tone = 'accent', accessibilityLabel }: {
  label: string;
  onPress: () => void;
  tone?: 'accent' | 'proof';
  accessibilityLabel?: string;
}) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      hitSlop={6}
      style={styles.headerButton}
    >
      <Text style={[type.small, { color: palette[tone], fontFamily: type.chip.fontFamily }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * A square icon control with the standard 44px hit area. `selected` is a toggle that is on
 * (filled plate); `dot` marks something waiting. The label is required: it is the only
 * name a screen reader gets.
 */
export function IconButton({
  icon,
  label,
  onPress,
  selected,
  tone = 'accent',
  dot = false,
  bordered = true,
  disabled = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  /** Set for a toggle: true is on. Leave out for a plain button. */
  selected?: boolean;
  tone?: 'accent' | 'proof' | 'muted';
  dot?: boolean;
  bordered?: boolean;
  disabled?: boolean;
}) {
  const palette = usePalette();
  const color = disabled ? palette.muted : selected ? palette.ground : palette[tone];
  return (
    <Pressable
      accessibilityRole={selected === undefined ? 'button' : 'switch'}
      accessibilityLabel={label}
      accessibilityState={{ disabled, ...(selected === undefined ? {} : { checked: selected }) }}
      disabled={disabled}
      hitSlop={4}
      pressScale={0.9}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={({ pressed }) => [
        styles.iconButton,
        {
          borderColor: selected ? palette.accent : tone === 'proof' ? palette.proof : palette.line,
          borderWidth: selected || tone === 'proof' ? 1 : 0,
          backgroundColor: selected ? palette.accent : bordered ? palette.raised : 'transparent',
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <Icon name={icon} size={20} color={color} />
      {dot ? <View style={[styles.iconDot, { backgroundColor: palette.proof, borderColor: palette.ground }]} /> : null}
    </Pressable>
  );
}

export function Rule() {
  const palette = usePalette();
  return <View style={{ height: StyleSheet.hairlineWidth * 2, backgroundColor: palette.line }} />;
}

const styles = StyleSheet.create({
  plate: { borderWidth: 1, borderRadius: radius.plate, padding: 18, gap: 12 },
  die: { gap: 2 },
  chip: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  button: { minHeight: 44, minWidth: 44, paddingHorizontal: 20, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  iconButton: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  iconDot: { position: 'absolute', top: 7, right: 7, width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
  headerButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
});
