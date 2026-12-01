import { CameraView, useCameraPermissions } from 'expo-camera';
import type { BarcodeScanningResult } from 'expo-camera';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { initialize } from '../lib/api';
import { parsePairingLink } from '../lib/pairing';
import { useSession } from '../lib/session';
import { mono, usePalette } from '../lib/theme';

/**
 * Pair by scanning the QR code `/remote start mobile` prints (or NovaDesk shows),
 * or by pasting the pairing link. The link is checked against the host before
 * it is saved, so a typo never leaves the phone "paired" to nothing.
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
        handled.current = false;
        return;
      }
      setBusy(true);
      setStatus('Connecting…');
      try {
        await initialize(pairing);
        await pair(pairing);
        router.replace('/');
      } catch (err) {
        setStatus((err as Error).message);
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

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: palette.ground }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.plate, { backgroundColor: palette.panel, borderColor: palette.line }]}>
          <Text style={[styles.chip, { color: palette.accent, borderColor: palette.accent }]}>PAIRING</Text>
          <Text style={[styles.heading, { color: palette.accent }]}>Strike a connection.</Text>
          <Text style={[styles.body, { color: palette.muted }]}>
            In NovaCode run /remote start mobile, or in NovaDesk open Settings → Connections → Phone, then
            scan the QR code. Your phone must be on the same Wi-Fi.
          </Text>

          {permission?.granted ? (
            focused && (
              <View style={[styles.camera, { borderColor: palette.accent }]}>
                <CameraView
                  style={StyleSheet.absoluteFill}
                  facing="back"
                  barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                  onBarcodeScanned={busy ? undefined : onScan}
                />
              </View>
            )
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={requestPermission}
              style={[styles.button, { backgroundColor: palette.accent }]}
            >
              <Text style={[styles.buttonText, { color: palette.ground }]}>
                {permission && !permission.canAskAgain ? 'Camera blocked: allow it in Settings' : 'Scan the QR code'}
              </Text>
            </Pressable>
          )}

          <Text style={[styles.label, { color: palette.muted }]}>Or paste the pairing link</Text>
          <TextInput
            value={link}
            onChangeText={setLink}
            placeholder="http://192.168.…/#token=…"
            placeholderTextColor={palette.muted}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            accessibilityLabel="Pairing link"
            style={[styles.input, { color: palette.ink, borderColor: palette.line, backgroundColor: palette.ground }]}
            onSubmitEditing={() => connect(link)}
          />
          <Pressable
            accessibilityRole="button"
            disabled={busy || !link.trim()}
            onPress={() => connect(link)}
            style={[styles.button, { backgroundColor: palette.accent, opacity: busy || !link.trim() ? 0.5 : 1 }]}
          >
            <Text style={[styles.buttonText, { color: palette.ground }]}>Pair</Text>
          </Pressable>
          {status ? (
            <Text accessibilityRole="alert" style={[styles.status, { color: palette.proof }]}>
              {status}
            </Text>
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, flexGrow: 1, justifyContent: 'center' },
  plate: { borderWidth: 2, padding: 18, gap: 12 },
  chip: { alignSelf: 'flex-start', borderWidth: 1, paddingHorizontal: 6, fontFamily: mono, fontSize: 11, letterSpacing: 1 },
  heading: { fontSize: 32, lineHeight: 36 },
  body: { fontFamily: mono, fontSize: 14, lineHeight: 21 },
  camera: { height: 260, borderWidth: 2, overflow: 'hidden' },
  label: { fontFamily: mono, fontSize: 13, marginTop: 8 },
  input: { borderWidth: 1, padding: 12, fontFamily: mono, minHeight: 44 },
  button: { minHeight: 44, paddingHorizontal: 18, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontFamily: mono, fontWeight: '600' },
  status: { fontFamily: mono, fontSize: 13 },
});
