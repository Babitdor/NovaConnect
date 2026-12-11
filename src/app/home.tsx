import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../components/Icon';
import type { IconName } from '../components/Icon';
import { BotsPane } from '../components/panes/BotsPane';
import { CodePane } from '../components/panes/CodePane';
import { DeskPane } from '../components/panes/DeskPane';
import { capabilitiesOf } from '../lib/api';
import { onOpened, registerPush, taken } from '../lib/notify';
import { useSession } from '../lib/session';
import { useKeyboardHeight } from '../lib/useKeyboard';
import { getItem, setItem } from '../lib/storage';
import { type, usePalette } from '../lib/theme';

type Tab = 'code' | 'desk' | 'bots';
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'code', label: 'NovaCode', icon: 'terminal' },
  { id: 'desk', label: 'NovaDesk', icon: 'monitor' },
  { id: 'bots', label: 'Bots', icon: 'message-circle' },
];
const KEY = 'novaconnect.tab';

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

  return (
    <View style={[styles.fill, { backgroundColor: palette.ground }]}>
      <Stack.Screen options={{ headerShown: false }} />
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
      {/* The keyboard takes the bar's place: the composer needs the room. */}
      {keyboard > 0 ? null : (
        <View accessibilityRole="tablist" style={[styles.tabbar, { paddingBottom: insets.bottom, borderColor: palette.line, backgroundColor: palette.ground }]}>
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
                style={[styles.tab, { borderColor: on ? palette.accent : 'transparent' }]}
              >
                <Icon name={icon} size={22} color={on ? palette.accent : palette.muted} />
                <Text style={[type.chip, { color: on ? palette.ink : palette.muted }]}>{label.toUpperCase()}</Text>
              </Pressable>
            );
          })}
          <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => router.push('/settings')} style={[styles.tab, { borderColor: 'transparent' }]}>
            <Icon name="settings" size={22} color={palette.muted} />
            <Text style={[type.chip, { color: palette.muted }]}>SETTINGS</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: 'none' },
  tabbar: { flexDirection: 'row', borderTopWidth: 1 },
  // A 2px plate edge marks the open tab; the whole cell is the touch target.
  tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 3, borderTopWidth: 2, marginTop: -1 },
  none: { textAlign: 'center', padding: 12 },
});
