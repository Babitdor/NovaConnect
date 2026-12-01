import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, Chip, DieHeader, LiveDot, Plate, Rule } from '../components/ui';
import { initialize } from '../lib/api';
import { useSession } from '../lib/session';
import { type, useTheme } from '../lib/theme';
import type { Appearance } from '../lib/theme';
import { usePoll } from '../lib/usePoll';

const APPEARANCES: { value: Appearance; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
];

/** The connection, the appearance, and what this app can and cannot do. */
export default function Settings() {
  const { palette, appearance, setAppearance } = useTheme();
  const { pairing, host, unpair } = useSession();
  const [reachable, setReachable] = useState<boolean | null>(null);
  const [checkedAt, setCheckedAt] = useState('');

  usePoll(
    useCallback(async () => {
      if (!pairing) return;
      try {
        await initialize(pairing);
        setReachable(true);
      } catch {
        setReachable(false);
      } finally {
        setCheckedAt(new Date().toLocaleTimeString());
      }
    }, [pairing]),
    5000,
    !!pairing,
  );

  const confirmUnpair = () =>
    Alert.alert(
      'Unpair this phone?',
      'The pairing code is deleted from this phone. To connect again, scan a new code.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unpair',
          style: 'destructive',
          onPress: async () => {
            await unpair();
            router.replace('/pair');
          },
        },
      ],
    );

  const address = pairing?.base.replace(/^https?:\/\//, '') ?? '';
  const version = Constants.expoConfig?.version ?? '';

  return (
    <ScrollView style={{ backgroundColor: palette.ground }} contentContainerStyle={styles.content}>
      <DieHeader die="02" title="Connection" />
      <Plate>
        {pairing ? (
          <>
            <View style={styles.row}>
              <LiveDot state={reachable == null ? 'idle' : reachable ? 'live' : 'fault'} />
              <Text style={[type.body, { color: palette.ink, flex: 1 }]}>{host ?? 'Host'}</Text>
              <Chip
                label={reachable == null ? 'checking' : reachable ? 'reachable' : 'unreachable'}
                tone={reachable == null ? 'muted' : reachable ? 'live' : 'proof'}
              />
            </View>
            <Text selectable style={[type.small, { color: palette.muted }]}>{address}</Text>
            {checkedAt ? <Text style={[type.meta, { color: palette.muted }]}>Checked {checkedAt}</Text> : null}
            <Rule />
            <Button label="Pair with another host" kind="ghost" onPress={() => router.push('/pair')} />
            <Button label="Unpair this phone" kind="danger" onPress={confirmUnpair} />
          </>
        ) : (
          <>
            <Text style={[type.body, { color: palette.muted }]}>This phone is not paired.</Text>
            <Button label="Pair" onPress={() => router.replace('/pair')} />
          </>
        )}
      </Plate>

      <DieHeader die="03" title="Appearance" />
      <Plate index={1}>
        <View style={styles.segment} accessibilityRole="radiogroup">
          {APPEARANCES.map((option) => {
            const selected = appearance === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                onPress={() => setAppearance(option.value)}
                style={[
                  styles.option,
                  { borderColor: selected ? palette.accent : palette.line },
                  selected && { backgroundColor: palette.accent },
                ]}
              >
                <Text style={[type.chip, { color: selected ? palette.ground : palette.ink }]}>
                  {option.label.toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={[type.meta, { color: palette.muted }]}>
          Dark is the unlit screen; light is the same plate in daylight.
        </Text>
      </Plate>

      <DieHeader die="04" title="Assay" caption="What this connection is, and is not." />
      <Plate index={2}>
        <Fact chip="Local network" text="The phone talks to the host directly over your Wi-Fi. Nothing goes through a cloud service." />
        <Fact chip="Plain HTTP" text="The link is not encrypted. Use it on networks you trust: anyone watching this network could read the pairing code." />
        <Fact chip="Auto-approve" text="While a phone is connected, NovaCode approves Nova's tool calls without asking, as it does for its other remote bridges." />
        <Fact chip="Revoke" text="Run /remote start mobile --new-code to unpair every phone at once." />
      </Plate>

      <Text style={[type.meta, styles.version, { color: palette.muted }]}>
        NovaConnect {version}
      </Text>
    </ScrollView>
  );
}

function Fact({ chip, text }: { chip: string; text: string }) {
  const { palette } = useTheme();
  return (
    <View style={styles.fact}>
      <Chip label={chip} />
      <Text style={[type.small, { color: palette.ink }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16, paddingBottom: 48 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  segment: { flexDirection: 'row', gap: 8 },
  option: { flex: 1, minHeight: 44, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  fact: { gap: 6 },
  version: { textAlign: 'center' },
});
