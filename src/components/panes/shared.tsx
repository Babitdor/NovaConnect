import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Image, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Computer } from '../../lib/api';
import { FADE, POP, useReducedMotion, useShake, useSpringTo } from '../../lib/motion';
import { usePresence } from '../../lib/presence';
import { useSession } from '../../lib/session';
import { getItem, setItem } from '../../lib/storage';
import { fonts, radius, type, usePalette } from '../../lib/theme';
import { Icon } from '../Icon';
import { Button, Float, IconButton, LiveDot } from '../ui';
import { Pressable } from '../Press';

export type TabId = 'code' | 'desk' | 'bots';

/** What a pane needs from the home screen: a way to switch tab, whether NovaBots exists, and the height the tab bar covers. */
export const TabsContext = createContext<{ go: (tab: TabId) => void; bots: boolean; bar: number }>({ go: () => {}, bots: false, bar: 0 });

/** Whether this pane's tab is the one showing: hidden panes stay mounted, and stop polling. */
export const PaneOn = createContext(true);

/** Which saved computer a tab shows, remembered per tab. */
export function useTabComputer(tab: TabId, computers: Computer[]) {
  const key = `novaconnect.tab.${tab}`;
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    getItem(key)
      .then(setChosen)
      .catch(() => {});
  }, [key]);
  const computer = computers.find((c) => c.id === chosen) ?? computers[0] ?? null;
  const choose = useCallback(
    (id: string) => {
      setChosen(id);
      setItem(key, id).catch(() => {});
    },
    [key],
  );
  return { computer, choose };
}

/** The computer a tab is showing, with its presence; tap to switch when there are several. */
export function ComputerChip({ computer, computers, onChoose }: { computer: Computer; computers: Computer[]; onChoose: (id: string) => void }) {
  const palette = usePalette();
  const { identity } = useSession();
  const presence = usePresence(computer, identity);
  const [open, setOpen] = useState(false);
  const online = presence ? presence.state === 'open' && presence.hostOnline : null;
  // The first connect after launch says nothing: the chat is already drawn from
  // the phone's copy, and "reconnecting" would report a drop that never happened.
  const first = presence?.state === 'connecting' && !presence.everOpened;
  const label = presence
    ? presence.state === 'refused'
      ? 'unpaired'
      : first
        ? ''
        : presence.state !== 'open'
        ? 'reconnecting'
        : presence.hostOnline
          ? 'online'
          : 'offline'
    : 'local';
  // Losing the computer shakes the chip and dims it; it brightens again on reconnect.
  const lost = online === false && !first;
  const shake = useShake(lost);
  const dim = useSpringTo(lost ? 0.7 : 1, FADE);
  return (
    <Animated.View style={[shake, { opacity: dim }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${computer.name}, ${label || 'connecting'}${computers.length > 1 ? '. Switch computer' : ''}`}
        disabled={computers.length < 2}
        onPress={() => setOpen((value) => !value)}
        style={[styles.chip, { backgroundColor: palette.raised }]}
      >
        <LiveDot state={online == null || first ? 'idle' : online ? 'live' : 'fault'} />
        <Text numberOfLines={1} style={[type.meta, styles.name, { color: palette.ink }]}>
          {computer.name}
        </Text>
        {label ? <Text style={[type.meta, { color: online === false && !first ? palette.proof : palette.muted }]}>{label}</Text> : null}
        {computers.length > 1 ? <Icon name={open ? 'chevron-up' : 'chevron-down'} size={14} color={palette.accent} /> : null}
      </Pressable>
      {open ? (
        <Menu style={[styles.menu, { borderColor: palette.line, backgroundColor: palette.panel }]}>
          {computers.map((c) => (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              accessibilityState={{ selected: c.id === computer.id }}
              onPress={() => {
                setOpen(false);
                onChoose(c.id);
              }}
              style={styles.option}
            >
              <Text style={[type.small, { color: c.id === computer.id ? palette.accent : palette.ink }]}>{c.name}</Text>
            </Pressable>
          ))}
        </Menu>
      ) : null}
    </Animated.View>
  );
}

/** A dropdown that springs open from its top-left corner. */
function Menu({ style, children }: { style: StyleProp<ViewStyle>; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [grow] = useState(() => new Animated.Value(reduced ? 1 : 0));
  useEffect(() => {
    if (reduced) return grow.setValue(1);
    const animation = Animated.spring(grow, { toValue: 1, ...POP });
    animation.start();
    return () => animation.stop();
  }, [reduced, grow]);
  return (
    <Animated.View
      style={[
        style,
        {
          transformOrigin: 'left top',
          opacity: grow.interpolate({ inputRange: [0, 0.6], outputRange: [0, 1], extrapolate: 'clamp' }),
          transform: [{ translateY: grow.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) }, { scale: grow.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/**
 * The bar every tab opens with: a round control at the left, the actions at the
 * thumb's end, and under them the page title in serif with the computer chip. It
 * owns the top inset, since the screen has no header of its own.
 */
export function PaneBar({ leading, actions, title, children }: { leading?: ReactNode; actions?: ReactNode; title?: string; children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const palette = usePalette();
  return (
    <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
      <View style={styles.row}>
        {leading}
        <View style={styles.actions}>{actions}</View>
      </View>
      {title ? (
        <Text numberOfLines={1} accessibilityRole="header" style={[styles.pageTitle, { color: palette.ink }]}>
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

/**
 * The content card: curved at the top, a step lighter than the ground, with a faint
 * edge along the curve only. It runs to the bottom of the screen, under the tab bar,
 * so the two are one surface.
 */
export function PaneCard({ children }: { children: ReactNode }) {
  const palette = usePalette();
  const { bar } = useContext(TabsContext);
  return <View style={[styles.card, { paddingBottom: bar, backgroundColor: palette.raised, borderColor: palette.raised }]}>{children}</View>;
}

/** The drawer's head: the wordmark, and NovaBots as the first entry when a NovaDesk is paired. */
export function DrawerHead({ onNavigate }: { onNavigate: () => void }) {
  const palette = usePalette();
  const { go, bots } = useContext(TabsContext);
  return (
    <View style={styles.head}>
      <Text style={[type.headline, { color: palette.ink }]}>NovaConnect</Text>
      {bots ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="NovaBots"
          onPress={() => {
            onNavigate();
            go('bots');
          }}
          style={styles.entry}
        >
          <Image source={require('../../../assets/emblem.png')} style={styles.emblem} accessibilityIgnoresInvertColors />
          <Text style={[type.body, { color: palette.ink }]}>NovaBots</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The drawer's foot, as in the reference: a settings circle and a wide pill beside it. */
export function DrawerFoot({ onNavigate }: { onNavigate: () => void }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <IconButton
        icon="settings"
        label="Settings"
        onPress={() => {
          onNavigate();
          router.push('/settings');
        }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Pair a computer"
        onPress={() => {
          onNavigate();
          router.push('/pair');
        }}
        style={[styles.pill, { backgroundColor: palette.raised }]}
      >
        <Text style={[type.body, { color: palette.muted }]}>Pair a computer</Text>
      </Pressable>
    </View>
  );
}

/** A tab with no computer of its kind yet. */
export function EmptyPane({ title, body }: { title: string; body: string }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { bar } = useContext(TabsContext);
  return (
    <View style={[styles.empty, { paddingBottom: 28 + bar }]}>
      <View style={[styles.corner, { top: insets.top + 8 }]}>
        <IconButton icon="settings" label="Settings" onPress={() => router.push('/settings')} />
      </View>
      <Float>
        <Text style={[type.headline, { color: palette.accent, textAlign: 'center' }]}>{title}</Text>
      </Float>
      <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>{body}</Text>
      <Button label="Pair a computer" onPress={() => router.push('/pair')} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: 14, paddingBottom: 12, gap: 6, zIndex: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pageTitle: { fontFamily: fonts.display, fontSize: 36, lineHeight: 42, letterSpacing: -0.6, paddingLeft: 2 },
  card: { flex: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, borderTopWidth: 1, overflow: 'hidden' },
  chip: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32, paddingHorizontal: 12, borderRadius: radius.pill },
  name: { maxWidth: 160 },
  menu: { position: 'absolute', top: 38, left: 0, minWidth: 200, borderWidth: 1, borderRadius: radius.plate, overflow: 'hidden', zIndex: 20 },
  option: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center' },
  head: { gap: 14, paddingBottom: 6 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48 },
  emblem: { width: 32, height: 32, borderRadius: 16 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 10 },
  pill: { flex: 1, minHeight: 44, borderRadius: radius.pill, paddingHorizontal: 18, justifyContent: 'center' },
  empty: { flex: 1, justifyContent: 'center', gap: 16, padding: 28 },
  corner: { position: 'absolute', right: 14 },
});
