import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Computer } from '../../lib/api';
import { usePresence } from '../../lib/presence';
import { useSession } from '../../lib/session';
import { getItem, setItem } from '../../lib/storage';
import { type, usePalette } from '../../lib/theme';
import { Button, LiveDot } from '../ui';

/** Which saved computer a tab shows, remembered per tab. */
export function useTabComputer(tab: 'code' | 'desk' | 'bots', computers: Computer[]) {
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
  const label = presence
    ? presence.state === 'refused'
      ? 'unpaired'
      : presence.state !== 'open'
        ? 'reconnecting'
        : presence.hostOnline
          ? 'online'
          : 'offline'
    : 'local';
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${computer.name}, ${label}${computers.length > 1 ? '. Switch computer' : ''}`}
        disabled={computers.length < 2}
        onPress={() => setOpen((value) => !value)}
        style={styles.chip}
      >
        <LiveDot state={online == null ? 'idle' : online ? 'live' : 'fault'} />
        <Text numberOfLines={1} style={[type.meta, styles.name, { color: palette.ink }]}>
          {computer.name}
        </Text>
        <Text style={[type.meta, { color: online === false ? palette.proof : palette.muted }]}>{label}</Text>
        {computers.length > 1 ? <Text style={[type.meta, { color: palette.accent }]}>{open ? '▴' : '▾'}</Text> : null}
      </Pressable>
      {open ? (
        <View style={[styles.menu, { borderColor: palette.line, backgroundColor: palette.panel }]}>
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
        </View>
      ) : null}
    </View>
  );
}

/** A tab with no computer of its kind yet. */
export function EmptyPane({ title, body }: { title: string; body: string }) {
  const palette = usePalette();
  return (
    <View style={styles.empty}>
      <Text style={[type.headline, { color: palette.accent, textAlign: 'center' }]}>{title}</Text>
      <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>{body}</Text>
      <Button label="Pair a computer" onPress={() => router.push('/pair')} />
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 4 },
  name: { maxWidth: 160 },
  menu: { position: 'absolute', top: 44, left: 0, minWidth: 200, borderWidth: 1, zIndex: 20 },
  option: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  empty: { flex: 1, justifyContent: 'center', gap: 16, padding: 28 },
});
