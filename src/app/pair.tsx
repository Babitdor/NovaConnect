import { CameraView, useCameraPermissions } from 'expo-camera';
import type { BarcodeScanningResult } from 'expo-camera';
import * as Device from 'expo-device';
import * as Haptics from '../lib/haptics';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Linking,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Icon } from '../components/Icon';
import { Input } from '../components/Input';
import { KeyboardScroll } from '../components/KeyboardScroll';
import { Button, Chip, DieHeader, Grow, Plate } from '../components/ui';
import { useReducedMotion } from '../lib/motion';
import { hostOf, initialize } from '../lib/api';
import type { LocalComputer } from '../lib/api';
import { newId } from '../lib/crypto';
import { getIdentity } from '../lib/identity';
import { parsePairingLink, parseRelayParams } from '../lib/pairing';
import type { PairingLink } from '../lib/pairing';
import { pairOverRelay } from '../lib/relay';
import { useSession } from '../lib/session';
import { fonts, type, usePalette, radius } from '../lib/theme';

/**
 * Pair by scanning the QR code `/remote start mobile` prints (or NovaDesk
 * shows), by opening it with the phone's own camera (a novaconnect:// link
 * lands here), or by pasting the link.
 *
 * Over the relay, both screens show the same six-digit code and the computer's
 * owner allows the phone there; the computer's sealed answer proves the phone
 * reached the computer that printed the code. A local link is checked against
 * the host before it is saved, so a typo never leaves the phone "paired" to nothing.
 */
export default function Pair() {
  const palette = usePalette();
  const { add, ready } = useSession();
  const focused = useIsFocused();
  const params = useLocalSearchParams<Record<string, string>>();
  const [permission, requestPermission] = useCameraPermissions();
  const [link, setLink] = useState('');
  const [status, setStatus] = useState(params.reason ?? '');
  const [busy, setBusy] = useState(false);
  // While the computer's owner confirms: the code to compare, and a way to give up.
  const [confirming, setConfirming] = useState<{ code: string; name: string; cancel: () => void } | null>(null);
  const handled = useRef(false);
  const reduced = useReducedMotion();
  const [paired, setPaired] = useState(false);

  const fail = useCallback((message: string, tone = Haptics.NotificationFeedbackType.Error) => {
    setStatus(message);
    Haptics.notificationAsync(tone).catch(() => {});
    handled.current = false;
  }, []);

  const connect = useCallback(
    async (parsed: PairingLink | null) => {
      if (!parsed) {
        fail(
          'That is not a NovaConnect pairing link. Scan the code NovaCode or NovaDesk shows.',
          Haptics.NotificationFeedbackType.Warning,
        );
        return;
      }
      setBusy(true);
      setStatus('');
      try {
        if (parsed.kind === 'local') {
          const computer: LocalComputer = {
            kind: 'local',
            id: `local-${newId()}`,
            name: parsed.base.replace(/^https?:\/\//, ''),
            base: parsed.base,
            token: parsed.token,
          };
          const host = await initialize(computer);
          await add({ ...computer, host });
        } else {
          const identity = await getIdentity();
          const device = {
            name: (Device.deviceName || Device.modelName || 'Phone').slice(0, 64),
            platform: Platform.OS,
          };
          const pairing = pairOverRelay(parsed, identity, device);
          setConfirming({ code: pairing.code, name: parsed.name, cancel: pairing.cancel });
          const result = await pairing.done;
          await add({
            kind: 'relay',
            id: parsed.hostId,
            name: result.name,
            host: hostOf(result.app),
            relay: parsed.relay,
            hostId: parsed.hostId,
            hostKey: parsed.hostKey,
            token: result.token,
          });
        }
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        // The screen blooms green, then home opens.
        if (reduced) router.replace('/');
        else {
          setPaired(true);
          setTimeout(() => router.replace('/'), BLOOM_MS);
        }
      } catch (err) {
        fail((err as Error).message);
      } finally {
        setBusy(false);
        setConfirming(null);
      }
    },
    [add, fail, reduced],
  );

  // Opened from a novaconnect://pair link (the phone's camera, or another app).
  const deepLink = params.h ? parseRelayParams(params) : null;
  const deepKey = deepLink ? `${deepLink.hostId}:${deepLink.secret}` : '';
  useEffect(() => {
    // On a cold start the saved computers load first, so adding one never overwrites them.
    if (!ready || !deepKey || handled.current) return;
    handled.current = true;
    connect(parseRelayParams(params));
    // Pair once per link, however often the params object is rebuilt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepKey, ready]);

  const onScan = useCallback(
    (result: BarcodeScanningResult) => {
      if (handled.current) return; // one scan at a time
      handled.current = true;
      connect(parsePairingLink(result.data));
    },
    [connect],
  );

  const blocked = permission && !permission.granted && !permission.canAskAgain;

  return (
    <View style={{ flex: 1, backgroundColor: palette.ground }}>
      <KeyboardScroll contentContainerStyle={styles.content}>
        <DieHeader die="00" title="Pairing" caption="One code pairs this phone with one computer." />
        {confirming ? (
          <Plate>
            <Chip label="Confirm on the computer" tone="live" strike />
            <Text style={[type.small, { color: palette.muted }]}>
              {confirming.name} is asking whether to allow this phone. Allow it there only if it shows this code:
            </Text>
            <Text
              accessibilityLabel={`Code ${confirming.code.split('').join(' ')}`}
              style={[styles.code, { color: palette.accent }]}
            >
              {confirming.code}
            </Text>
            <Button label="Cancel" kind="ghost" onPress={confirming.cancel} />
          </Plate>
        ) : null}
        {confirming ? null : (
        <Plate>
          <Chip label="Any network" />
          <Text style={[type.headline, { color: palette.accent }]}>Strike a connection.</Text>
          <Text style={[type.small, { color: palette.muted }]}>
            In NovaCode run /remote start mobile. In NovaDesk open Settings → Connections → Phone.
            Then scan the code. Over a relay it works from any Wi-Fi or mobile data; a local code needs the same Wi-Fi.
          </Text>

          {permission?.granted ? (
            focused ? (
              <View style={styles.mount}>
                <View style={[styles.camera, { backgroundColor: palette.screen }]}>
                  <CameraView
                    style={StyleSheet.absoluteFill}
                    facing="back"
                    barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                    onBarcodeScanned={busy ? undefined : onScan}
                  />
                  {busy ? null : <ScanLine />}
                </View>
                {(['tl', 'tr', 'bl', 'br'] as const).map((corner) => (
                  <View key={corner} style={[styles.corner, styles[corner], { borderColor: palette.accent }]} />
                ))}
                <Text style={[type.chip, styles.caption, { color: palette.accent }]}>
                  {busy ? 'CONNECTING…' : 'POINT AT THE QR CODE'}
                </Text>
              </View>
            ) : null
          ) : blocked ? (
            <Button label="Allow the camera in Settings" kind="ghost" onPress={() => Linking.openSettings()} />
          ) : (
            <Button label="Scan the QR code" onPress={requestPermission} />
          )}
        </Plate>

        )}

        {confirming ? null : (
        <Plate index={1}>
          <Text style={[type.chip, { color: palette.accent }]}>OR PASTE THE PAIRING LINK</Text>
          <Input
            value={link}
            onChangeText={setLink}
            placeholder="novaconnect://pair?… or http://…/#token=…"
            placeholderTextColor={palette.muted}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            keyboardType="url"
            returnKeyType="go"
            accessibilityLabel="Pairing link"
            style={[styles.input, { color: palette.ink, borderColor: palette.line, backgroundColor: palette.ground }]}
            onSubmitEditing={() => connect(parsePairingLink(link))}
          />
          <Button label="Pair" busy={busy} disabled={!link.trim()} onPress={() => connect(parsePairingLink(link))} />
        </Plate>
        )}

        {status ? (
          <Text accessibilityRole="alert" style={[type.small, { color: palette.proof }]}>
            {status}
          </Text>
        ) : null}
      </KeyboardScroll>
      {paired ? <Bloom /> : null}
    </View>
  );
}

const BLOOM_MS = 520;
const CAMERA = 280;

/** A line of light sweeping down the viewfinder while it looks for a code. */
function ScanLine() {
  const palette = usePalette();
  const reduced = useReducedMotion();
  const [sweep] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) return;
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(sweep, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(sweep, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [reduced, sweep]);
  if (reduced) return null;
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.scan, { backgroundColor: palette.accent, transform: [{ translateY: sweep.interpolate({ inputRange: [0, 1], outputRange: [12, CAMERA - 14] }) }] }]}
    />
  );
}

/** Paired: a green disc blooms from the middle of the screen with a check at its heart. */
function Bloom() {
  const palette = usePalette();
  const [grow] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const animation = Animated.timing(grow, { toValue: 1, duration: BLOOM_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [grow]);
  return (
    <View pointerEvents="none" style={styles.bloom} accessibilityLiveRegion="polite" accessibilityLabel="Paired">
      <Animated.View
        style={[
          styles.disc,
          {
            backgroundColor: palette.live,
            opacity: grow.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.95, 1] }),
            transform: [{ scale: grow.interpolate({ inputRange: [0, 1], outputRange: [0.2, 24] }) }],
          },
        ]}
      />
      <Grow>
        <Icon name="check" size={56} color={palette.ground} />
      </Grow>
    </View>
  );
}

const CORNER = 22;
const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  mount: { padding: 8 },
  camera: { height: CAMERA, overflow: 'hidden' },
  scan: { position: 'absolute', left: 12, right: 12, top: 0, height: 2, borderRadius: 1, opacity: 0.8 },
  bloom: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  disc: { position: 'absolute', width: 80, height: 80, borderRadius: 40 },
  corner: { position: 'absolute', width: CORNER, height: CORNER },
  tl: { top: 0, left: 0, borderTopWidth: 2, borderLeftWidth: 2 },
  tr: { top: 0, right: 0, borderTopWidth: 2, borderRightWidth: 2 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 2, borderLeftWidth: 2 },
  br: { bottom: 0, right: 0, borderBottomWidth: 2, borderRightWidth: 2 },
  caption: { textAlign: 'center', marginTop: 10 },
  input: { borderWidth: 1, borderRadius: radius.field, padding: 14, fontFamily: fonts.mono, fontSize: 14, minHeight: 44 },
  code: { fontFamily: fonts.monoBold, fontSize: 40, lineHeight: 48, letterSpacing: 4, textAlign: 'center' },
});
