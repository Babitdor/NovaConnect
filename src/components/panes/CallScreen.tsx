import { File } from 'expo-file-system';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import * as Haptics from '../../lib/haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../Icon';
import { SPEECH_RECORDING } from '../../lib/speech';
import { MIN_SPEECH_MS, startVad, stepVad } from '../../lib/vad';
import type { Vad } from '../../lib/vad';
import { fonts, type, usePalette } from '../../lib/theme';
import { Pressable } from '../Press';

const METER_MS = 100;

/**
 * A call with a bot, like a phone call: it listens on its own, sends what you said
 * when you stop talking, waits while the bot works, and listens again once the
 * bot has finished speaking. Mute pauses the listening; End hangs up.
 *
 * `busy` is true while a turn is on its way or the bot is working, `speaking`
 * while a reply is being read out: it never listens over either.
 */
export function CallScreen({
  name,
  avatar,
  busy,
  speaking,
  problem,
  onHeard,
  onListen,
  onEnd,
}: {
  name: string;
  avatar: ReactNode;
  busy: boolean;
  speaking: boolean;
  problem: string;
  onHeard: (base64: string) => void;
  /** Each time it starts listening: the computer can load its speech model while you talk. */
  onListen?: () => void;
  onEnd: () => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const recorder = useAudioRecorder(SPEECH_RECORDING);
  const level = useAudioRecorderState(recorder, METER_MS);
  const [muted, setMuted] = useState(false);
  const [denied, setDenied] = useState(false);
  const [started] = useState(() => Date.now());
  const [now, setNow] = useState(started);
  const vad = useRef<Vad>(startVad());
  const recording = useRef(false);
  const finishing = useRef(false);
  // How far into the take the last reading was: the detector counts real time, not readings.
  const lastMs = useRef(0);
  // What the microphone is hearing, 0 to 1, and whether that has been speech: the proof it works.
  const [meter, setMeter] = useState(0);
  const [hearing, setHearing] = useState(false);
  // Enough speech has been heard to send: "Send now" shows, whatever the detector decides.
  const [heard, setHeard] = useState(false);
  const [fault, setFault] = useState('');
  // Bumped to listen again after a take that was dropped or could not be read.
  const [round, setRound] = useState(0);

  const listening = !muted && !busy && !speaking && !denied;
  // The latest onListen, read when a take starts: as a dependency, a new function each render would restart the take.
  const listened = useRef(onListen);
  useEffect(() => {
    listened.current = onListen;
  });

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  // Listen whenever it is the user's turn; stop (and drop what was heard) when it is not.
  useEffect(() => {
    let live = true;
    const begin = async () => {
      try {
        const permission = await requestRecordingPermissionsAsync();
        if (!permission.granted) {
          setDenied(true);
          return;
        }
        await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
        await recorder.prepareToRecordAsync();
        if (!live) return;
        vad.current = startVad();
        lastMs.current = 0;
        finishing.current = false;
        setHeard(false);
        setHearing(false);
        recorder.record();
        recording.current = true;
        listened.current?.();
      } catch {
        recording.current = false;
        setFault('The microphone could not start. Mute and unmute to try again.');
      }
    };
    if (listening) void begin();
    return () => {
      live = false;
      if (recording.current) {
        recording.current = false;
        recorder.stop().catch(() => {});
      }
    };
  }, [listening, recorder, round]);

  // End the take. Sent when it held speech; otherwise (or if it cannot be read) listen again.
  const finish = useCallback(
    async (spoke: boolean) => {
      if (finishing.current) return;
      finishing.current = true;
      recording.current = false;
      try {
        await recorder.stop();
        const uri = recorder.uri;
        if (spoke && uri) {
          Haptics.selectionAsync().catch(() => {});
          setFault('');
          onHeard(await new File(uri).base64());
          return;
        }
      } catch {
        setFault('That recording could not be read. Listening again.');
      }
      finishing.current = false;
      setRound((r) => r + 1);
    },
    [recorder, onHeard],
  );

  // Each level reading: has the user started, or stopped, talking?
  useEffect(() => {
    if (!listening || !recording.current || finishing.current || typeof level.metering !== 'number') return;
    // Keyed on the take's clock as well as the level: in a quiet moment the level repeats
    // (often exactly -160 dB), and a detector that only ran on change would never see the
    // pause that ends a turn.
    const at = level.durationMillis ?? 0;
    const elapsed = at - lastMs.current;
    if (elapsed <= 0) return;
    lastMs.current = at;
    const step = stepVad(vad.current, level.metering, elapsed);
    vad.current = step.vad;
    setMeter(Math.max(0, Math.min(1, (level.metering + 60) / 60)));
    setHearing(step.vad.speaking && step.vad.quietMs === 0);
    setHeard(step.vad.spokeMs >= MIN_SPEECH_MS);
    if (step.done) void finish(step.spoke);
  }, [level.metering, level.durationMillis, listening, recorder, finish]);

  const hangUp = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    onEnd();
  };

  const seconds = Math.floor((now - started) / 1000);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const status = denied
    ? 'NovaConnect needs the microphone to hear you.'
    : speaking
      ? `${name} is speaking`
      : busy
        ? `${name} is thinking…`
        : muted
          ? 'Muted'
          : hearing
            ? 'Hearing you…'
            : 'Listening…';

  return (
    <Modal visible animationType="slide" onRequestClose={hangUp}>
      <View style={[styles.fill, { backgroundColor: palette.ground, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
        <View style={styles.center}>
          <View style={[styles.ring, { borderColor: speaking ? palette.accent : listening ? palette.proof : palette.line }]}>{avatar}</View>
          <Text style={[type.title, { color: palette.ink, marginTop: 20 }]}>{name}</Text>
          <Text style={[type.small, { color: palette.muted, fontFamily: fonts.mono }]}>{clock}</Text>
          <Text accessibilityLiveRegion="polite" style={[type.small, { color: palette.accent, marginTop: 12, textAlign: 'center' }]}>
            {status}
          </Text>
          {listening ? (
            <View accessibilityElementsHidden style={[styles.meter, { borderColor: palette.line }]}>
              <View style={[styles.meterFill, { width: `${Math.round(meter * 100)}%`, backgroundColor: hearing ? palette.accent : palette.live }]} />
            </View>
          ) : null}
          {fault && !problem ? <Text style={[type.meta, { color: palette.proof, marginTop: 12, textAlign: 'center', paddingHorizontal: 24 }]}>{fault}</Text> : null}
          {problem ? <Text style={[type.meta, { color: palette.proof, marginTop: 12, textAlign: 'center', paddingHorizontal: 24 }]}>{problem}</Text> : null}
        </View>
        <View style={styles.controls}>
          {listening && heard ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Send what you said now" onPress={() => void finish(true)} style={[styles.button, { borderColor: palette.accent, backgroundColor: palette.accent }]}>
              <Icon name="send" size={26} color={palette.ground} />
              <Text style={[type.chip, { color: palette.ground }]}>SEND NOW</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Mute"
            accessibilityState={{ checked: muted }}
            onPress={() => setMuted((m) => !m)}
            style={[styles.button, { borderColor: palette.accent, backgroundColor: muted ? palette.accent : 'transparent' }]}
          >
            <Icon name={muted ? 'mic-off' : 'mic'} size={26} color={muted ? palette.ground : palette.accent} />
            <Text style={[type.chip, { color: muted ? palette.ground : palette.accent }]}>{muted ? 'UNMUTE' : 'MUTE'}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="End call" onPress={hangUp} style={[styles.button, { borderColor: palette.proof, backgroundColor: palette.proof }]}>
            <Icon name="phone-off" size={26} color={palette.ground} />
            <Text style={[type.chip, { color: palette.ground }]}>END CALL</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'space-between' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ring: { width: 132, height: 132, borderRadius: 66, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  meter: { width: 160, height: 6, borderRadius: 3, borderWidth: 1, marginTop: 14, justifyContent: 'center' },
  meterFill: { height: 4 },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 16 },
  button: { minWidth: 128, minHeight: 76, borderRadius: 38, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 20 },
});
