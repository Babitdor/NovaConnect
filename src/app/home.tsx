import * as Haptics from 'expo-haptics';
import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../components/Icon';
import type { IconName } from '../components/Icon';
import { BotsPane } from '../components/panes/BotsPane';
import { CodePane } from '../components/panes/CodePane';
import { DeskPane } from '../components/panes/DeskPane';
import { TabsContext } from '../components/panes/shared';
import { capabilitiesOf } from '../lib/api';
import { onOpened, registerPush, taken } from '../lib/notify';
import { useSession } from '../lib/session';
import { useKeyboardHeight } from '../lib/useKeyboard';
import { getItem, setItem } from '../lib/storage';
import { SLIDE, SETTLE, useReducedMotion } from '../lib/motion';
import { radius, type, usePalette } from '../lib/theme';
import { Pressable } from '../components/Press';

type Tab = 'code' | 'desk' | 'bots';
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'code', label: 'NovaCode', icon: 'terminal' },
  { id: 'desk', label: 'NovaDesk', icon: 'monitor' },
  { id: 'bots', label: 'NovaBots', icon: 'message-circle' },
];
const KEY = 'novaconnect.tab';
const PAD = 28;

/** A pane that settles in when its tab opens: a short rise and fade on a spring. */
function Pane({ on, children }: { on: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!on || reduced) return;
    progress.setValue(0);
    Animated.spring(progress, { toValue: 1, ...SETTLE }).start();
  }, [on, reduced, progress]);
  return (
    <Animated.View
      style={[
        styles.fill,
        !on && styles.hidden,
        { opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** The hosts, side by side: NovaCode's sessions, NovaDesk's tasks and NovaDesk's Bots. */
export default function Home() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const { computers, setHostOf, ready } = useSession();
  const [tab, setTab] = useState<Tab | null>(null);
  // A pane stays mounted once opened, so switching back keeps its place.
  const [visited, setVisited] = useState<Set<Tab>>(new Set());

  const code = computers.filter((c) => c.host === 'NovaCode CLI');
  const desk = computers.filter((c) => c.host === 'NovaDesk');

  // A computer saved before its kind was known is asked once.
  useEffect(() => {
    for (const computer of computers) {
      if (!computer.host) capabilitiesOf(computer).then((caps) => setHostOf(computer.id, caps.host)).catch(() => {});
    }
  }, [computers, setHostOf]);

  useEffect(() => {
    registerPush(computers).catch(() => {});
  }, [computers]);

  // A tapped notification opens its tab; the pane opens the task or bot.
  useEffect(
    () =>
      ready
        ? onOpened(({ computer, tab: next }) => {
            if (!computers.some((c) => c.id === computer)) return taken(); // forgotten since: nothing to open
            setTab(next);
            setItem(KEY, next).catch(() => {});
          })
        : undefined,
    [ready, computers],
  );

  useEffect(() => {
    getItem(KEY)
      .then((saved) => setTab(saved === 'desk' || saved === 'code' || saved === 'bots' ? saved : null))
      .catch(() => setTab(null));
  }, []);

  // Bots live on NovaDesk; the tab shows once a NovaDesk is paired.
  const tabs = TABS.filter((t) => t.id !== 'bots' || desk.length);
  const active: Tab = tab && tabs.some((t) => t.id === tab) ? tab : code.length || !desk.length ? 'code' : 'desk';
  const shown = (id: Tab) => id === active || visited.has(id);

  const choose = (next: Tab) => {
    Haptics.selectionAsync().catch(() => {});
    setVisited((seen) => new Set(seen).add(active));
    setTab(next);
    setItem(KEY, next).catch(() => {});
  };

  const [barWidth, setBarWidth] = useState(0);
  const cell = tabs.length ? (barWidth - PAD * 2) / tabs.length : 0;
  const reduced = useReducedMotion();
  const [pill] = useState(() => new Animated.Value(0));
  const index = Math.max(0, tabs.findIndex((t) => t.id === active));
  useEffect(() => {
    if (!cell) return;
    const to = PAD + index * cell;
    if (reduced) pill.setValue(to);
    else Animated.spring(pill, { toValue: to, ...SLIDE }).start();
  }, [index, cell, reduced, pill]);
  const nav = { go: choose, bots: desk.length > 0 };

  return (
    <TabsContext.Provider value={nav}>
      <View style={[styles.fill, { backgroundColor: palette.ground }]}>
        <Stack.Screen options={{ headerShown: false }} />
        {shown('code') ? (
          <Pane on={active === 'code'}>
            <CodePane computers={code} />
          </Pane>
        ) : null}
        {shown('desk') ? (
          <Pane on={active === 'desk'}>
            <DeskPane computers={desk} />
          </Pane>
        ) : null}
        {shown('bots') && desk.length ? (
          <Pane on={active === 'bots'}>
            <BotsPane computers={desk} />
          </Pane>
        ) : null}
        {!computers.length ? <Text style={[type.small, styles.none, { color: palette.muted }]}>No computers paired yet.</Text> : null}
        {/* The keyboard takes the bar's place: the composer needs the room. */}
        {keyboard > 0 ? null : (
          <View
            accessibilityRole="tablist"
            onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
            style={[styles.tabbar, { paddingBottom: Math.max(insets.bottom, 10), backgroundColor: palette.ground }]}
          >
            {cell ? <Animated.View style={[styles.pill, { width: cell, backgroundColor: palette.raised, transform: [{ translateX: pill }] }]} /> : null}
            {tabs.map(({ id, label, icon }) => {
              const on = id === active;
              const count = id === 'code' ? code.length : desk.length;
              return (
                <Pressable
                  key={id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${label}, ${count} ${count === 1 ? 'computer' : 'computers'}`}
                  onPress={() => choose(id)}
                  pressScale={0.88}
                  style={styles.tab}
                >
                  <Icon name={icon} size={24} color={on ? palette.accent : palette.muted} />
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    </TabsContext.Provider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
  // Icons only, as in the reference; the lit tab sits on a pill that springs between cells.
  tabbar: { flexDirection: 'row', paddingHorizontal: PAD, paddingTop: 8 },
  tab: { flex: 1, height: 56, alignItems: 'center', justifyContent: 'center' },
  pill: { position: 'absolute', top: 8, left: 0, height: 56, borderRadius: radius.pill },
  none: { textAlign: 'center', padding: 12 },
});
