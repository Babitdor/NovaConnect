import * as Haptics from '../lib/haptics';
import { Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../components/Icon';
import type { IconName } from '../components/Icon';
import { BotsPane } from '../components/panes/BotsPane';
import { CodePane } from '../components/panes/CodePane';
import { DeskPane } from '../components/panes/DeskPane';
import { PaneOn, TabsContext } from '../components/panes/shared';
import type { TabId as Tab } from '../components/panes/shared';
import { capabilitiesOf } from '../lib/api';
import { onOpened, registerPush, taken } from '../lib/notify';
import { useSession } from '../lib/session';
import { useKeyboardHeight } from '../lib/useKeyboard';
import { getItem, setItem } from '../lib/storage';
import { BOUNCE, FADE, INDICATOR, useReducedMotion } from '../lib/motion';
import { radius, type, usePalette } from '../lib/theme';
import { Pressable } from '../components/Press';
import { Pop } from '../components/ui';

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'code', label: 'NovaCode', icon: 'terminal' },
  { id: 'desk', label: 'NovaDesk', icon: 'monitor' },
  { id: 'bots', label: 'NovaBots', icon: 'message-circle' },
];
const KEY = 'novaconnect.tab';
const PAD = 28;
/** The lit tab's pill: a compact capsule centred in its cell. */
const PILL = 76;
const TAB = 56;
const TOP = 8;

/**
 * A pane that settles in when its tab opens, on an expressive spring (a small
 * rebound) with a fade on an effects spring. It slides in from the side you
 * are heading to (`from` 1 is the right, -1 the left); with no direction (a
 * notification opened it) it rises.
 */
function Pane({ on, from, children }: { on: boolean; from: number; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [rise] = useState(() => new Animated.Value(0));
  const [slide] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!on || reduced) return;
    rise.setValue(from ? 0 : 14);
    slide.setValue(from * 36);
    fade.setValue(0);
    const animation = Animated.parallel([
      Animated.spring(rise, { toValue: 0, ...BOUNCE }),
      Animated.spring(slide, { toValue: 0, ...BOUNCE }),
      Animated.spring(fade, { toValue: 1, ...FADE }),
    ]);
    animation.start();
    return () => animation.stop();
    // The direction is read when the tab opens; it never replays the slide by itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, reduced, rise, slide, fade]);
  return (
    <Animated.View style={[styles.fill, !on && styles.hidden, { opacity: fade, transform: [{ translateX: slide }, { translateY: rise }] }]}>
      <PaneOn.Provider value={on}>{children}</PaneOn.Provider>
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
  // Which way the last tab change went: 1 rightwards, -1 leftwards, 0 not by the bar.
  const [from, setFrom] = useState(0);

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
            setFrom(0);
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
    const order = (id: Tab) => tabs.findIndex((t) => t.id === id);
    setFrom(Math.sign(order(next) - order(active)));
    setVisited((seen) => new Set(seen).add(active));
    setTab(next);
    setItem(KEY, next).catch(() => {});
  };

  const [barWidth, setBarWidth] = useState(0);
  const cell = tabs.length ? (barWidth - PAD * 2) / tabs.length : 0;
  const pillWidth = Math.min(cell, PILL);
  const reduced = useReducedMotion();
  const [pill] = useState(() => new Animated.Value(0));
  // The pill stretches as it leaves for the next tab, then gathers itself there.
  const [stretch] = useState(() => new Animated.Value(1));
  const placed = useRef(false);
  const index = Math.max(0, tabs.findIndex((t) => t.id === active));
  useEffect(() => {
    if (!cell) return;
    const to = PAD + index * cell + (cell - pillWidth) / 2;
    if (reduced || !placed.current) {
      placed.current = true;
      pill.setValue(to);
      return;
    }
    Animated.parallel([
      Animated.spring(pill, { toValue: to, ...INDICATOR }),
      Animated.sequence([
        Animated.timing(stretch, { toValue: 1.45, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(stretch, { toValue: 1, ...INDICATOR }),
      ]),
    ]).start();
  }, [index, cell, pillWidth, reduced, pill, stretch]);
  // The bar floats on the pane's own surface, which runs on beneath it; the pane keeps this much clear.
  const under = Math.max(insets.bottom, 10);
  const bar = keyboard > 0 ? 0 : TOP + TAB + under;
  const nav = { go: choose, bots: desk.length > 0, bar };

  return (
    <TabsContext.Provider value={nav}>
      <View style={[styles.fill, { backgroundColor: palette.ground }]}>
        <Stack.Screen options={{ headerShown: false }} />
        {shown('code') ? (
          <Pane on={active === 'code'} from={from}>
            <CodePane computers={code} />
          </Pane>
        ) : null}
        {shown('desk') ? (
          <Pane on={active === 'desk'} from={from}>
            <DeskPane computers={desk} />
          </Pane>
        ) : null}
        {shown('bots') && desk.length ? (
          <Pane on={active === 'bots'} from={from}>
            <BotsPane computers={desk} />
          </Pane>
        ) : null}
        {!computers.length ? <Text style={[type.small, styles.none, { color: palette.muted, marginBottom: bar }]}>No computers paired yet.</Text> : null}
        {/* The keyboard takes the bar's place: the composer needs the room. */}
        {keyboard > 0 ? null : (
          <View
            accessibilityRole="tablist"
            onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
            style={[styles.tabbar, { paddingBottom: under }]}
          >
            {cell ? <Animated.View style={[styles.pill, { width: pillWidth, backgroundColor: palette.raised, transform: [{ translateX: pill }, { scaleX: stretch }] }]} /> : null}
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
                  <Pop on={on}>
                    <Icon name={icon} size={24} color={on ? palette.ink : palette.muted} />
                  </Pop>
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
  // Icons only; the lit tab sits on a compact pill that springs between cells.
  tabbar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', paddingHorizontal: PAD, paddingTop: TOP },
  tab: { flex: 1, height: TAB, alignItems: 'center', justifyContent: 'center' },
  pill: { position: 'absolute', top: TOP, left: 0, height: TAB, borderRadius: radius.pill },
  none: { textAlign: 'center', padding: 12 },
});
