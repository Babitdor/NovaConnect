import * as Haptics from '../lib/haptics';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, StyleSheet, Switch, Text, View } from 'react-native';
import type { LayoutRectangle, StyleProp, ViewProps, ViewStyle } from 'react-native';

import { Icon } from './Icon';
import type { IconName } from './Icon';
import { INDICATOR, POP, useFloat, usePop, useReducedMotion, useSpringTo, useStrike } from '../lib/motion';
import type { StrikeSize } from '../lib/motion';
import { radius, type, usePalette } from '../lib/theme';
import { Pressable } from './Press';

/**
 * The phosphor building blocks in the rounded layout: pills and circles on
 * phosphor ground. Depth is a hairline or a raised tint, never blur or shadow.
 */

/** Any content that rises in on mount: the struck plate's motion, without the plate. */
export function Strike({ index = 0, size = 'plate', style, children, ...rest }: ViewProps & { index?: number; size?: StrikeSize }) {
  const motion = useStrike(size, index);
  return (
    <Animated.View {...rest} style={[style, motion]}>
      {children}
    </Animated.View>
  );
}

/** Content that pops each time `on` turns true (a choice made, a toggle switched on). */
export function Pop({ on, style, onLayout, children }: { on: boolean; style?: StyleProp<ViewStyle>; onLayout?: ViewProps['onLayout']; children: ReactNode }) {
  const motion = usePop(on);
  return (
    <Animated.View onLayout={onLayout} style={[style, motion]}>
      {children}
    </Animated.View>
  );
}

/**
 * Content that grows in as it appears, past full size and back. With `on`
 * false it sits a little smaller (a send button with nothing to send) and
 * swells again when `on` turns true.
 */
export function Grow({ on = true, style, children }: { on?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const scale = useSpringTo(on ? 1 : 0.86, POP, 0.6);
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}

/** Floats gently while it shows: an empty state waiting for something to happen. */
export function Float({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const motion = useFloat();
  return <Animated.View style={[style, motion]}>{children}</Animated.View>;
}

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
      {/* One line: a pill's round ends would cut through a second. */}
      <Text numberOfLines={1} style={[type.chip, { color }]}>
        {label.toUpperCase()}
      </Text>
    </Animated.View>
  );
}

/** The live dot: mint while connected, red on a fault, a hairline when idle. Live, a halo breathes out of it. */
export function LiveDot({ state }: { state: 'live' | 'idle' | 'fault' }) {
  const palette = usePalette();
  const reduced = useReducedMotion();
  const color = state === 'live' ? palette.live : state === 'fault' ? palette.proof : palette.line;
  const [pulse] = useState(() => new Animated.Value(0));
  const breathing = state === 'live' && !reduced;
  const pop = usePop(state === 'live'); // coming back online pops the dot
  useEffect(() => {
    if (!breathing) return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => {
      animation.stop();
      pulse.setValue(0);
    };
  }, [breathing, pulse]);
  return (
    <Animated.View style={[styles.dot, { backgroundColor: color }, pop]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {breathing ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.halo,
            {
              backgroundColor: color,
              opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
              transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }],
            },
          ]}
        />
      ) : null}
    </Animated.View>
  );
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
      <Pop on={!!selected}>
        <Icon name={icon} size={20} color={color} />
      </Pop>
      {dot ? <View style={[styles.iconDot, { backgroundColor: palette.proof, borderColor: palette.ground }]} /> : null}
    </Pressable>
  );
}

/** A setting that is on or off: its name, what it does, and the switch. */
export function SwitchRow({ label, caption, value, disabled = false, onChange }: { label: string; caption?: string; value: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  const palette = usePalette();
  return (
    <View style={styles.switchRow}>
      <View style={styles.grow}>
        <Text style={[type.small, { color: palette.ink }]}>{label}</Text>
        {caption ? <Text style={[type.meta, { color: palette.muted }]}>{caption}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityHint={caption}
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          Haptics.selectionAsync().catch(() => {});
          onChange(next);
        }}
        trackColor={{ true: palette.accent, false: palette.line }}
        thumbColor={palette.ink}
        style={{ opacity: disabled ? 0.5 : 1 }}
      />
    </View>
  );
}

/** One choice of several, as pills that wrap. */
export function Choices<T extends string>({
  label,
  options,
  value,
  disabled = false,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string; detail?: string }[];
  value: T;
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const palette = usePalette();
  const reduced = useReducedMotion();
  // Where each pill sits, so one highlight can slide between them (they wrap, so x and y).
  const [boxes, setBoxes] = useState<Record<string, LayoutRectangle>>({});
  const box = boxes[value];
  const [at] = useState(() => new Animated.ValueXY());
  const [size] = useState(() => new Animated.ValueXY());
  const placed = useRef(false);
  useEffect(() => {
    if (!box) return;
    const to = { x: box.x, y: box.y };
    const extent = { x: box.width, y: box.height };
    if (reduced || !placed.current) {
      placed.current = true;
      at.setValue(to);
      size.setValue(extent);
      return;
    }
    // Width and height cannot run on the native driver, so the highlight moves on JS.
    const spring = { ...INDICATOR, useNativeDriver: false };
    const animation = Animated.parallel([Animated.spring(at, { ...spring, toValue: to }), Animated.spring(size, { ...spring, toValue: extent })]);
    animation.start();
    return () => animation.stop();
  }, [box, reduced, at, size]);
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.choices, { opacity: disabled ? 0.5 : 1 }]}>
      {box ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.highlight, { backgroundColor: palette.accent, left: at.x, top: at.y, width: size.x, height: size.y }]}
        />
      ) : null}
      {options.map((option) => {
        const on = option.id === value;
        return (
          <Pop
            key={option.id}
            on={on}
            onLayout={(event) => {
              const layout = event.nativeEvent.layout;
              setBoxes((old) => ({ ...old, [option.id]: layout }));
            }}
          >
          <Pressable
            accessibilityRole="radio"
            accessibilityLabel={option.detail ? `${option.label}: ${option.detail}` : option.label}
            accessibilityState={{ checked: on, disabled }}
            disabled={disabled}
            onPress={() => {
              if (on) return;
              Haptics.selectionAsync().catch(() => {});
              onChange(option.id);
            }}
            style={[styles.choice, { borderColor: on ? palette.accent : palette.line, backgroundColor: on && !box ? palette.accent : 'transparent' }]}
          >
            <Text style={[type.small, { color: on ? palette.ground : palette.ink }]}>{option.label}</Text>
          </Pressable>
          </Pop>
        );
      })}
    </View>
  );
}

export function Rule() {
  const palette = usePalette();
  return <View style={{ height: StyleSheet.hairlineWidth * 2, backgroundColor: palette.line }} />;
}

const styles = StyleSheet.create({
  plate: { borderWidth: 1, borderRadius: radius.plate, padding: 18, gap: 12 },
  die: { gap: 2 },
  chip: { alignSelf: 'flex-start', maxWidth: '100%', borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  halo: { position: 'absolute', top: 0, left: 0, width: 8, height: 8, borderRadius: 4 },
  button: { minHeight: 44, minWidth: 44, paddingHorizontal: 20, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  iconButton: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  iconDot: { position: 'absolute', top: 7, right: 7, width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
  grow: { flex: 1 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  highlight: { position: 'absolute', borderRadius: radius.pill },
  choice: { minHeight: 44, paddingHorizontal: 16, borderWidth: 1, borderRadius: radius.pill, justifyContent: 'center' },
  headerButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
});
