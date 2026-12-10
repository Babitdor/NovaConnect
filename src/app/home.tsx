import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BotsPane } from '../components/panes/BotsPane';
import { CodePane } from '../components/panes/CodePane';
import { DeskPane } from '../components/panes/DeskPane';
import { HeaderButton } from '../components/ui';
import { capabilitiesOf } from '../lib/api';
import { onOpened, registerPush, taken } from '../lib/notify';
import { useSession } from '../lib/session';
import { getItem, setItem } from '../lib/storage';
import { fonts, type, usePalette } from '../lib/theme';

type Tab = 'code' | 'desk' | 'bots';
const TABS: { id: Tab; label: string }[] = [
  { id: 'code', label: 'NovaCode' },
  { id: 'desk', label: 'NovaDesk' },
  { id: 'bots', label: 'Bots' },
];
const KEY = 'novaconnect.tab';

/** The hosts, side by side: NovaCode's sessions, NovaDesk's tasks and NovaDesk's Bots. */
export default function Home() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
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

  return (
    <View style={[styles.fill, { backgroundColor: palette.ground }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: insets.top + 4, borderColor: palette.line }]}>
        <View style={styles.tabs} accessibilityRole="tablist">
          {tabs.map(({ id, label }) => {
            const on = id === active;
            const count = id === 'code' ? code.length : desk.length;
            return (
              <Pressable
                key={id}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${label}, ${count} ${count === 1 ? 'computer' : 'computers'}`}
                onPress={() => choose(id)}
                style={[styles.tab, { borderColor: on ? palette.accent : 'transparent' }]}
              >
                <Text style={[styles.tabText, tabs.length > 2 && styles.tabTight, { color: on ? palette.ink : palette.muted, fontFamily: fonts.display }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        <HeaderButton label="Settings" onPress={() => router.push('/settings')} />
      </View>
      {shown('code') ? (
        <View style={[styles.fill, active !== 'code' && styles.hidden]}>
          <CodePane computers={code} />
        </View>
      ) : null}
      {shown('desk') ? (
        <View style={[styles.fill, active !== 'desk' && styles.hidden]}>
          <DeskPane computers={desk} />
        </View>
      ) : null}
      {shown('bots') && desk.length ? (
        <View style={[styles.fill, active !== 'bots' && styles.hidden]}>
          <BotsPane computers={desk} />
        </View>
      ) : null}
      {!computers.length ? <Text style={[type.small, styles.none, { color: palette.muted }]}>No computers paired yet.</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
  header: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: 12, borderBottomWidth: 1 },
  tabs: { flexDirection: 'row', gap: 18 },
  tab: { borderBottomWidth: 2, paddingBottom: 6, minHeight: 44, justifyContent: 'flex-end' },
  tabText: { fontSize: 26, lineHeight: 30, letterSpacing: -0.3 },
  tabTight: { fontSize: 22, lineHeight: 26 },
  none: { textAlign: 'center', padding: 12 },
});
