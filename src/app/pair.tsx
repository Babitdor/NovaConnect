import { CameraView, useCameraPermissions } from 'expo-camera';
import type { BarcodeScanningResult } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Button, Chip, DieHeader, Plate } from '../components/ui';
import { initialize } from '../lib/api';
import { parsePairingLink } from '../lib/pairing';
import { useSession } from '../lib/session';
import { fonts, type, usePalette } from '../lib/theme';

/**
 * Pair by scanning the QR code `/remote start mobile` prints (or NovaDesk
 * shows), or by pasting the pairing link. The host is asked before the
 * pairing is saved, so a typo never leaves the phone "paired" to nothing.
 */
export default function Pair() {
  const palette = usePalette();
  const { pair } = useSession();
  const focused = useIsFocused();
  const { reason } = useLocalSearchParams<{ reason?: string }>();
  const [permission, requestPermission] = useCameraPermissions();
  const [link, setLink] = useState('');
  const [status, setStatus] = useState(reason ?? '');
  const [busy, setBusy] = useState(false);
  const handled = useRef(false);

  const connect = useCallback(
    async (raw: string) => {
      const pairing = parsePairingLink(raw);
      if (!pairing) {
        setStatus('That is not a NovaConnect pairing link. It looks like http://…/#token=…');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        handled.current = false;
        return;
      }
      setBusy(true);
      setStatus('');
      try {
        await initialize(pairing);
        await pair(pairing);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        router.replace('/');
      } catch (err) {
        setStatus((err as Error).message);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        handled.current = false;
      } finally {
        setBusy(false);
      }
    },
    [pair],
  );

  const onScan = useCallback(
    (result: BarcodeScanningResult) => {
      if (handled.current) return; // one scan at a time
      handled.current = true;
      connect(result.data);
    },
    [connect],
  );

  const blocked = permission && !permission.granted && !permission.canAskAgain;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: palette.ground }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <DieHeader die="00" title="Pairing" caption="One code pairs this phone with one host." />
        <Plate>
          <Chip label="Local network" />
          <Text style={[type.headline, { color: palette.accent }]}>Strike a connection.</Text>
          <Text style={[type.small, { color: palette.muted }]}>
            In NovaCode run /remote start mobile. In NovaDesk open Settings → Connections → Phone.
            Then scan the code. Your phone must be on the same Wi-Fi.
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

        <Plate index={1}>
          <Text style={[type.chip, { color: palette.accent }]}>OR PASTE THE PAIRING LINK</Text>
          <TextInput
            value={link}
            onChangeText={setLink}
            placeholder="http://192.168.…/#token=…"
            placeholderTextColor={palette.muted}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            keyboardType="url"
            returnKeyType="go"
            accessibilityLabel="Pairing link"
            style={[styles.input, { color: palette.ink, borderColor: palette.line, backgroundColor: palette.ground }]}
            onSubmitEditing={() => connect(link)}
          />
          <Button label="Pair" busy={busy} disabled={!link.trim()} onPress={() => connect(link)} />
        </Plate>

        {status ? (
          <Text accessibilityRole="alert" style={[type.small, { color: palette.proof }]}>
            {status}
          </Text>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const CORNER = 22;
const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  mount: { padding: 8 },
  camera: { height: 280, overflow: 'hidden' },
  corner: { position: 'absolute', width: CORNER, height: CORNER },
  tl: { top: 0, left: 0, borderTopWidth: 2, borderLeftWidth: 2 },
  tr: { top: 0, right: 0, borderTopWidth: 2, borderRightWidth: 2 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 2, borderLeftWidth: 2 },
  br: { bottom: 0, right: 0, borderBottomWidth: 2, borderRightWidth: 2 },
  caption: { textAlign: 'center', marginTop: 10 },
  input: { borderWidth: 1, padding: 12, fontFamily: fonts.mono, fontSize: 14, minHeight: 44 },
});
