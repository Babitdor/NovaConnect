import Constants from 'expo-constants';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert, Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, Chip, Choices, DieHeader, LiveDot, Plate, Rule, SwitchRow } from '../components/ui';
import { initialize } from '../lib/api';
import type { Computer } from '../lib/api';
import { b64d, b64e, publicKey, sha256hex } from '../lib/crypto';
import { registerPush } from '../lib/notify';
import { syncLink } from '../lib/link';
import { setPref, usePref } from '../lib/prefs';
import type { TextSize } from '../lib/prefsShape';
import { usePresence } from '../lib/presence';
import { useSession } from '../lib/session';
import { THEMES, type, useTheme, radius } from '../lib/theme';
import type { Appearance } from '../lib/theme';
import { usePoll } from '../lib/usePoll';
import { Markdown } from '../components/Markdown';
import { Pressable } from '../components/Press';

const CHOICES: { value: Appearance; label: string; caption: string }[] = [
  { value: 'system', label: 'System', caption: 'Phosphor, dark or light with the phone' },
  ...Object.entries(THEMES).map(([value, theme]) => ({ value: value as Appearance, label: theme.label, caption: theme.caption })),
];

const SIZES: { id: TextSize; label: string }[] = [
  { id: 'small', label: 'Small' },
  { id: 'normal', label: 'Normal' },
  { id: 'large', label: 'Large' },
  { id: 'larger', label: 'Larger' },
];

/** Saved computers, how the app looks and behaves, and what it can and cannot do. */
export default function Settings() {
  const { palette, appearance, setAppearance, keepAwake, setKeepAwake } = useTheme();
  const { computers, computer, identity, select, forget } = useSession();
  const textSize = usePref('textSize');
  const reasoning = usePref('reasoning');
  const shortcuts = usePref('shortcuts');
  const notifications = usePref('notifications');
  const haptics = usePref('haptics');
  const still = usePref('still');
  const stayConnected = usePref('stayConnected');
  const { reason } = useLocalSearchParams<{ reason?: string }>();
  const fingerprint = useMemo(() => {
    if (!identity) return '';
    const hex = sha256hex(b64e(publicKey(b64d(identity.key)))).slice(0, 16).toUpperCase();
    return hex.match(/.{4}/g)!.join(' ');
  }, [identity]);

  const open = async (target: Computer) => {
    await select(target.id);
    router.replace('/');
  };

  const remove = (target: Computer) => {
    const run = async () => {
      await forget(target.id);
      if (computers.length <= 1) router.replace('/pair');
    };
    const message =
      target.kind === 'relay'
        ? `This phone unpairs itself from ${target.name}. To connect again, scan a new code there.`
        : `The pairing code for ${target.name} is deleted from this phone.`;
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.(message)) run();
      return;
    }
    Alert.alert(`Remove ${target.name}?`, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: run },
    ]);
  };

  const version = Constants.expoConfig?.version ?? '';

  return (
    <ScrollView showsVerticalScrollIndicator={false} style={{ backgroundColor: palette.ground }} contentContainerStyle={styles.content}>
      <DieHeader die="02" title="Computers" caption="Tap one to open it." />
      {reason ? (
        <Text accessibilityRole="alert" style={[type.small, { color: palette.proof }]}>
          {reason}
        </Text>
      ) : null}
      <Plate>
        {computers.length ? (
          computers.map((item, index) => (
            <View key={item.id} style={styles.gap}>
              {index ? <Rule /> : null}
              <ComputerRow item={item} current={item.id === computer?.id} onOpen={() => open(item)} onRemove={() => remove(item)} />
            </View>
          ))
        ) : (
          <Text style={[type.body, { color: palette.muted }]}>No computers yet.</Text>
        )}
        <Rule />
        <Button label="Pair a computer" kind="ghost" onPress={() => router.push('/pair')} />
      </Plate>

      <DieHeader die="03" title="Appearance" />
      <Plate index={1}>
        <View style={styles.themes} accessibilityRole="radiogroup">
          {CHOICES.map((option) => (
            <ThemeCard key={option.value} option={option} selected={appearance === option.value} onPress={() => setAppearance(option.value)} />
          ))}
        </View>
        <Rule />
        <SwitchRow label="Reduce motion" caption="Screens and messages appear without sliding. The phone's own setting always counts too." value={still} onChange={(on) => setPref('still', on)} />
      </Plate>

      <DieHeader die="04" title="Chat" caption="Plan, Lite, Code Mode and the rest are in the Modes pill beside the message box." />
      <Plate index={2}>
        <View style={styles.gap}>
          <Text style={[type.small, { color: palette.ink }]}>Text size</Text>
          <Choices label="Text size" options={SIZES} value={textSize} onChange={(size) => setPref('textSize', size)} />
          <Markdown text="Messages and **code** like `npm test` are shown at this size." />
        </View>
        <Rule />
        <SwitchRow label="Show reasoning" caption="The lines that open what Nova was thinking." value={reasoning} onChange={(on) => setPref('reasoning', on)} />
        <Rule />
        <SwitchRow label="Suggest commands" caption="The row of commands above an empty message box." value={shortcuts} onChange={(on) => setPref('shortcuts', on)} />
        <Rule />
        <SwitchRow
          label="Keep the screen on while Nova works"
          caption="So a long turn stays in view. The screen sleeps as usual once it ends."
          value={keepAwake}
          onChange={setKeepAwake}
        />
      </Plate>

      <DieHeader die="05" title="This phone" />
      <Plate index={3}>
        {Platform.OS === 'web' ? null : (
          <>
            <SwitchRow
              label="Notifications"
              caption="When Nova needs you, and when a task finishes or fails. Sent by computers paired over the relay."
              value={notifications}
              onChange={(on) => {
                setPref('notifications', on);
                registerPush(computers).catch(() => {});
              }}
            />
            <Button label="Sounds and permissions" kind="ghost" accessibilityLabel="Open this app's settings on the phone" onPress={() => Linking.openSettings().catch(() => {})} />
            <Rule />
          </>
        )}
        {Platform.OS === 'android' ? (
          <>
            <SwitchRow
              label="Stay connected in the background"
              caption="Keeps the link to your computers open while you use other apps, so the chat is current the moment you come back. Android shows a quiet notification while it does, and it uses a little more battery."
              value={stayConnected}
              onChange={(on) => {
                setPref('stayConnected', on);
                syncLink();
              }}
            />
            <Rule />
          </>
        ) : null}
        <SwitchRow label="Vibration" caption="A light tap under your finger for buttons and alerts." value={haptics} onChange={(on) => setPref('haptics', on)} />
      </Plate>

      <DieHeader die="06" title="Assay" caption="What this connection is, and is not." />
      <Plate index={4}>
        <Fact chip="Relay" text="Through your NovaConnect relay, from any Wi-Fi or mobile data, with no VPN and no open ports on the computer." />
        <Fact chip="End to end" text="Messages are sealed on this phone and opened only on the computer (X25519, ChaCha20-Poly1305). The relay forwards them; it cannot read or keep them." />
        <Fact chip="Approvals" text="When Nova asks before running a tool, the request appears in the session. Approve or reject it from here." />
        <Fact chip="Revoke" text="Remove a computer here, or revoke this phone on the computer (/remote revoke, or NovaDesk's phone list)." />
        <Fact chip="Local network" text="A local code talks to the computer directly over your Wi-Fi, in plain HTTP. Use it on networks you trust." />
        {fingerprint ? (
          <Text selectable style={[type.meta, { color: palette.muted }]}>
            {`This phone's key: ${fingerprint}`}
          </Text>
        ) : null}
      </Plate>

      <Text style={[type.meta, styles.version, { color: palette.muted }]}>
        NovaConnect {version}
      </Text>
    </ScrollView>
  );
}

function ComputerRow({
  item,
  current,
  onOpen,
  onRemove,
}: {
  item: Computer;
  current: boolean;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const { palette } = useTheme();
  const { identity } = useSession();
  const presence = usePresence(item, identity);
  const [reachable, setReachable] = useState<boolean | null>(null);
  usePoll(
    useCallback(async () => {
      try {
        await initialize(item);
        setReachable(true);
      } catch {
        setReachable(false);
      }
    }, [item]),
    5000,
    item.kind === 'local' && current,
  );
  const online = presence ? presence.state === 'open' && presence.hostOnline : reachable;
  const label = presence
    ? presence.state === 'refused'
      ? 'unpaired'
      : presence.state !== 'open'
        ? 'connecting'
        : presence.hostOnline
          ? 'online'
          : 'offline'
    : reachable == null
      ? 'local'
      : reachable
        ? 'reachable'
        : 'unreachable';
  const where = item.kind === 'relay' ? item.relay.replace(/^https?:\/\//, '') : item.base.replace(/^https?:\/\//, '');
  return (
    <View style={styles.gap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${item.name}, ${label}`}
        accessibilityState={{ selected: current }}
        onPress={onOpen}
        style={styles.row}
      >
        <LiveDot state={online == null ? 'idle' : online ? 'live' : 'fault'} />
        <View style={{ flex: 1 }}>
          <Text style={[type.body, { color: current ? palette.accent : palette.ink }]} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={[type.meta, { color: palette.muted }]} numberOfLines={1}>
            {`${item.host ?? 'Nova'} · ${item.kind === 'relay' ? 'relay' : 'local'} · ${where}`}
          </Text>
        </View>
        <Chip label={label} tone={online ? 'live' : online === false ? 'proof' : 'muted'} />
      </Pressable>
      <Button label={`Remove ${item.name}`} kind="danger" onPress={onRemove} />
    </View>
  );
}

function ThemeCard({ option, selected, onPress }: { option: (typeof CHOICES)[number]; selected: boolean; onPress: () => void }) {
  const { palette } = useTheme();
  const theme = THEMES[option.value === 'system' ? 'dark' : option.value];
  const swatch = theme.palette;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${option.label}: ${option.caption}`}
      onPress={onPress}
      style={[styles.theme, { borderColor: selected ? palette.accent : palette.line, borderWidth: selected ? 2 : 1 }]}
    >
      <View style={[styles.swatch, { backgroundColor: swatch.ground }]}>
        {option.value === 'system' ? <View style={[styles.half, { backgroundColor: THEMES.light.palette.ground }]} /> : null}
        <Text style={[type.title, { color: swatch.ink }]}>Aa</Text>
        <View style={styles.lights}>
          {[swatch.accent, swatch.live, swatch.proof].map((color) => (
            <View key={color} style={[styles.light, { backgroundColor: color }]} />
          ))}
        </View>
      </View>
      <Text style={[type.chip, { color: selected ? palette.accent : palette.ink }]}>{option.label.toUpperCase()}</Text>
      <Text numberOfLines={2} style={[type.meta, { color: palette.muted }]}>{option.caption}</Text>
    </Pressable>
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
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  gap: { gap: 10 },
  themes: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  theme: { width: '47%', flexGrow: 1, padding: 8, gap: 4, borderRadius: radius.plate },
  swatch: { height: 64, padding: 8, justifyContent: 'space-between', overflow: 'hidden', borderRadius: radius.field },
  half: { position: 'absolute', top: 0, bottom: 0, right: 0, width: '50%' },
  lights: { flexDirection: 'row', gap: 4 },
  light: { width: 14, height: 6, borderRadius: 3 },
  fact: { gap: 6 },
  version: { textAlign: 'center' },
});
