import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CodePane } from '../components/panes/CodePane';
import { DeskPane } from '../components/panes/DeskPane';
import { HeaderButton } from '../components/ui';
import { capabilitiesOf } from '../lib/api';
import { useSession } from '../lib/session';
import { getItem, setItem } from '../lib/storage';
import { fonts, type, usePalette } from '../lib/theme';

type Tab = 'code' | 'desk';
const TABS: { id: Tab; label: string }[] = [
  { id: 'code', label: 'NovaCode' },
  { id: 'desk', label: 'NovaDesk' },
];
const KEY = 'novaconnect.tab';

/** The two hosts, side by side: NovaCode's sessions and NovaDesk's tasks. */
export default function Home() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { computers, setHostOf } = useSession();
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
    getItem(KEY)
      .then((saved) => setTab(saved === 'desk' || saved === 'code' ? saved : null))
      .catch(() => setTab(null));
  }, []);

  const active: Tab = tab ?? (code.length || !desk.length ? 'code' : 'desk');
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
          {TABS.map(({ id, label }) => {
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
                <Text style={[styles.tabText, { color: on ? palette.ink : palette.muted, fontFamily: on ? fonts.display : fonts.display }]}>{label}</Text>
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
  none: { textAlign: 'center', padding: 12 },
});
