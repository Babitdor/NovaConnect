import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { File } from 'expo-file-system';
import * as Haptics from '../../lib/haptics';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Command } from '../../lib/api';
import { matchCommands } from '../../lib/items';
import { activeModes } from '../../lib/modes';
import type { Mode } from '../../lib/modes';
import { fonts, radius, type, usePalette } from '../../lib/theme';
import { newId } from '../../lib/crypto';
import { SPEECH_RECORDING } from '../../lib/speech';
import { Grow, Strike } from '../ui';
import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { Sheet } from '../Sheet';
import { Pressable } from '../Press';
import { approvalIcon } from './Modes';

export type Attachment = { uri: string; base64: string };
export type SendMode = 'send' | 'steer' | 'queue';

const SIDE = 1280;
const BARS = 24; // the waveform's dots, newest on the right
const QUIET = -50; // dB at which a dot is flat

/** A recording as base64: expo-file-system reads it on a phone; the web has only a blob URL. */
async function readRecording(uri: string): Promise<string> {
  if (Platform.OS !== 'web') return new File(uri).base64();
  const blob = await (await fetch(uri)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** A metering reading (dB, 0 is loudest) as 0..1. */
const level = (db: number | undefined) => Math.max(0, Math.min(1, ((db ?? QUIET) - QUIET) / -QUIET));

/** A picked photo, shrunk to at most 1280 px and re-encoded as JPEG for the trip. */
async function prepare(asset: ImagePicker.ImagePickerAsset): Promise<Attachment> {
  const scale = Math.min(1, SIDE / Math.max(asset.width || SIDE, asset.height || SIDE));
  const context = ImageManipulator.manipulate(asset.uri);
  if (scale < 1) context.resize({ width: Math.round((asset.width || SIDE) * scale) });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.72, base64: true });
  return { uri: saved.uri, base64: saved.base64 ?? '' };
}

type Props = {
  /** NovaCode offers slash commands, photos and voice; NovaDesk steers or queues; a Bot takes voice and queues. */
  host: 'code' | 'desk' | 'bot';
  running: boolean;
  /** How long the running turn has taken, e.g. "1:23". */
  elapsed?: string;
  /** The keyboard is up: the conversation already lifts the composer above it. */
  keyboardOpen?: boolean;
  commands: Command[];
  busy: boolean;
  onSend: (text: string, extra: { images: Attachment[]; audio?: string; mode: SendMode; id: string }) => Promise<boolean>;
  /** Speech to text on the computer (NovaDesk): the words come back into the box. */
  onTranscribe?: (audio: string) => Promise<string>;
  /** The microphone has opened: the computer can load its speech model while you talk. */
  onListen?: () => void;
  onStop: () => void;
  shortcuts?: string[];
  /** The session's modes; with none (a Bot, or an older computer) there is no pill. */
  modes?: Mode[];
  onModes?: () => void;
  /** How the agent asks before it acts (the hand button); none on an older computer. */
  approval?: Mode;
  onApproval?: () => void;
};

export function Composer({ host, running, elapsed = '', keyboardOpen = false, commands, busy, onSend, onTranscribe, onListen, onStop, shortcuts = [], modes = [], onModes, approval, onApproval }: Props) {
  const palette = usePalette();
  const [draft, setDraft] = useState('');
  const [images, setImages] = useState<Attachment[]>([]);
  const [menu, setMenu] = useState(false);
  const [deskMode, setDeskMode] = useState<'steer' | 'queue'>('steer');
  const [note, setNote] = useState('');
  const [palette_, setPaletteOpen] = useState(false);
  const recorder = useAudioRecorder(SPEECH_RECORDING);
  const recording = useAudioRecorderState(recorder);
  const [levels, setLevels] = useState<number[]>([]);
  const [hearing, setHearing] = useState(false); // the computer is turning the recording into words
  const meter = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopMeter = () => {
    if (meter.current) clearInterval(meter.current);
    meter.current = null;
    setLevels([]);
  };
  useEffect(() => () => {
    if (meter.current) clearInterval(meter.current);
  }, []);
  const suggestions = useMemo(() => matchCommands(commands, draft.trim()), [commands, draft]);
  const code = host === 'code';
  const bot = host === 'bot';
  const lit = activeModes(modes);
  const modesLabel = `Modes. ${lit.length ? `On: ${lit.map((m) => m.options?.find((o) => o.id === m.value)?.label ?? m.label).join(', ')}` : 'None on'}`;
  const canSend = !busy && (draft.trim().length > 0 || images.length > 0);
  const mode: SendMode = running && !bot ? (code ? 'steer' : deskMode) : 'send';

  // One send at a time, decided synchronously: `busy` only changes after a render, so
  // two quick taps (or a tap and the keyboard's send key) would both get through.
  const inFlight = useRef(false);
  // A retry of the same draft keeps its id, so a host that already took it can drop the repeat.
  const attempt = useRef<{ key: string; id: string } | null>(null);

  const submit = async (text = draft) => {
    if (inFlight.current || busy || (!text.trim() && !images.length)) return;
    inFlight.current = true;
    try {
      setNote('');
      const key = `${text.trim()}|${images.length}`;
      if (attempt.current?.key !== key) attempt.current = { key, id: newId() };
      const ok = await onSend(text.trim(), { images, mode, id: attempt.current.id });
      if (ok) {
        attempt.current = null;
        setDraft('');
        setImages([]);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
    } finally {
      inFlight.current = false;
    }
  };

  const pick = async (camera: boolean) => {
    setMenu(false);
    setNote('');
    try {
      const permission = camera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setNote(camera ? 'NovaConnect needs the camera to take a photo.' : 'NovaConnect needs your photos to attach one.');
        return;
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.9, allowsMultipleSelection: !camera, selectionLimit: 4 };
      const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled) return;
      const ready = await Promise.all(result.assets.slice(0, 4 - images.length).map(prepare));
      setImages((list) => [...list, ...ready].slice(0, 4));
    } catch {
      setNote('That photo could not be attached.');
    }
  };

  /** Ends the recording and reads it back as base64, or null when there is nothing. */
  const finish = async () => {
    stopMeter();
    await recorder.stop();
    const uri = recorder.uri;
    return uri ? await readRecording(uri) : null;
  };

  /** ■ on NovaDesk: stop, and put what was said in the box to edit before sending. */
  const stopToText = async () => {
    if (inFlight.current || !onTranscribe) return;
    inFlight.current = true;
    setHearing(true);
    try {
      const base64 = await finish();
      const words = base64 ? (await onTranscribe(base64)).trim() : '';
      if (words) setDraft((text) => [text.trim(), words].filter(Boolean).join(' '));
      else setNote('Nothing was heard. Try again a little closer to the phone.');
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'The recording could not be turned into text.');
    } finally {
      setHearing(false);
      inFlight.current = false;
    }
  };

  const toggleRecording = async () => {
    setNote('');
    if (recording.isRecording) {
      if (inFlight.current) return;
      inFlight.current = true;
      setHearing(!!onTranscribe);
      try {
        const base64 = await finish();
        if (!base64) return;
        if (onTranscribe) {
          // NovaDesk takes text: send what was typed and said together.
          const text = [draft.trim(), (await onTranscribe(base64)).trim()].filter(Boolean).join(' ');
          if (!text) setNote('Nothing was heard. Try again a little closer to the phone.');
          else if (await onSend(text, { images: [], mode, id: newId() })) setDraft('');
        } else if (await onSend(draft.trim(), { images: [], audio: base64, mode, id: newId() })) setDraft('');
      } catch (err) {
        setNote(onTranscribe && err instanceof Error ? err.message : 'The voice note could not be read.');
      } finally {
        setHearing(false);
        inFlight.current = false;
      }
      return;
    }
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      setNote('NovaConnect needs the microphone to record a voice note.');
      return;
    }
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    onListen?.();
    meter.current = setInterval(() => {
      const db = recorder.getStatus().metering;
      setLevels((list) => [...list, level(db)].slice(-BARS));
    }, 90);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  };

  const cancelRecording = async () => {
    stopMeter();
    await recorder.stop();
  };

  const voice = recording.isRecording || hearing;
  const sendLabel = busy ? '…' : mode === 'steer' ? 'Steer' : mode === 'queue' ? 'Queue' : 'Send';

  return (
    <View style={[styles.wrap, { paddingBottom: 8 }]}>
      {suggestions.length ? (
        <Strike size="chip" style={[styles.suggestions, { borderColor: palette.line, backgroundColor: palette.panel }]}>
          {suggestions.map((command) => (
            <Pressable
              key={command.command}
              accessibilityRole="button"
              accessibilityLabel={`/${command.command}: ${command.description}`}
              onPress={() => setDraft(`/${command.command} `)}
              style={styles.suggestion}
            >
              <Text style={[type.small, { color: palette.accent, fontFamily: fonts.monoBold }]}>/{command.command}</Text>
              <Text numberOfLines={1} style={[type.meta, styles.grow, { color: palette.muted }]}>
                {command.description}
              </Text>
            </Pressable>
          ))}
        </Strike>
      ) : null}

      {!draft && !running && shortcuts.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
          {shortcuts.map((shortcut) => (
            <Pressable
              key={shortcut}
              accessibilityRole="button"
              onPress={() => setDraft(`${shortcut} `)}
              style={[styles.chip, { borderColor: palette.line }]}
            >
              <Text style={[type.chip, { color: palette.accent }]}>{shortcut}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {images.length ? (
        <View style={styles.attachments}>
          {images.map((image, index) => (
            <Strike key={image.uri} size="chip" index={index}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove photo"
                onPress={() => setImages((list) => list.filter((_, i) => i !== index))}
                style={[styles.attachment, { borderColor: palette.line }]}
              >
                <Image source={{ uri: image.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                <View style={[styles.remove, { backgroundColor: palette.ground }]}>
                  <Icon name="x" size={12} color={palette.accent} />
                </View>
              </Pressable>
            </Strike>
          ))}
        </View>
      ) : null}

      {menu ? (
        <Strike size="chip" style={[styles.menu, { borderColor: palette.line, backgroundColor: palette.panel }]}>
          {Platform.OS !== 'web' ? <MenuButton label="Take a photo" onPress={() => pick(true)} /> : null}
          <MenuButton label="Choose photos" onPress={() => pick(false)} />
        </Strike>
      ) : null}

      {note ? <Text style={[type.meta, styles.note, { color: palette.proof }]}>{note}</Text> : null}

      {(
        <View style={[styles.box, { borderColor: palette.line, backgroundColor: palette.panel }]}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={bot ? 'Message this bot' : running ? (code ? 'Steer Nova' : mode === 'queue' ? 'Queue a message' : 'Steer the running turn') : code ? 'Message Nova, or / for commands' : 'Message this task'}
            placeholderTextColor={palette.muted}
            multiline
            accessibilityLabel="Message"
            style={[styles.input, { color: palette.ink }]}
          />
          {voice ? (
            <View style={styles.tools}>
              <Round icon="x" label="Discard the recording" onPress={cancelRecording} disabled={hearing} />
              <Wave levels={levels} active={recording.isRecording} />
              {onTranscribe ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Stop and write what you said"
                  accessibilityState={{ busy: hearing, disabled: hearing }}
                  disabled={hearing}
                  onPress={stopToText}
                  pressScale={0.9}
                  style={[styles.round, { backgroundColor: palette.raised }]}
                >
                  {hearing ? <ActivityIndicator color={palette.ink} /> : <View style={[styles.stopMark, { backgroundColor: palette.ink }]} />}
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={onTranscribe ? 'Send what you said' : 'Send voice note'}
                disabled={hearing}
                onPress={toggleRecording}
                pressScale={0.9}
                style={[styles.round, { backgroundColor: palette.accent }]}
              >
                <Icon name="arrow-up" size={22} color={palette.ground} />
              </Pressable>
            </View>
          ) : (
          <View style={styles.tools}>
            {code ? <Round icon="plus" label="Attach a photo" expanded={menu} onPress={() => setMenu((value) => !value)} /> : null}
            {running && !code && !bot ? (
              <Round
                icon={deskMode === 'queue' ? 'list' : 'navigation'}
                label={`${deskMode === 'queue' ? 'Queueing' : 'Steering'}. Switch to ${deskMode === 'queue' ? 'steer' : 'queue'}`}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setDeskMode((value) => (value === 'queue' ? 'steer' : 'queue'));
                }}
              />
            ) : null}
            {approval ? (
              <Round
                icon={approvalIcon(approval.value)}
                label={`Permissions: ${approval.options?.find((o) => o.id === approval.value)?.label ?? 'unknown'}. Change`}
                onPress={() => onApproval?.()}
              />
            ) : null}
            {!modes.length ? null : running ? (
              <Round icon="sliders" label={modesLabel} onPress={() => onModes?.()} />
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel={modesLabel} onPress={onModes} style={[styles.pill, { backgroundColor: palette.raised }]}>
                <Icon name="sliders" size={16} color={palette.ink} />
                <Text style={[styles.pillText, { color: palette.ink }]}>Modes</Text>
                {lit.length ? <Text style={[styles.pillText, { color: palette.accent }]}>{lit.length}</Text> : null}
              </Pressable>
            )}
            {running ? (
              <View
                accessible
                accessibilityLabel={`Working${elapsed ? ` for ${elapsed}` : ''}. ${bot ? 'Messages wait their turn' : code ? 'Messages steer Nova' : deskMode === 'queue' ? 'Messages queue' : 'Messages steer'}`}
                style={[styles.pill, { backgroundColor: palette.raised }]}
              >
                {/* Beside the modes button there is room for one of the two on a narrow phone. */}
                {modes.length && elapsed ? null : <Text style={[styles.pillText, { color: palette.ink }]}>Working</Text>}
                {elapsed ? <Text style={[styles.pillText, { color: palette.muted }]}>{elapsed}</Text> : null}
              </View>
            ) : code && commands.length && modes.length ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`All ${commands.length} commands`}
                onPress={() => setPaletteOpen(true)}
                pressScale={0.9}
                style={[styles.round, { backgroundColor: palette.raised }]}
              >
                <Text style={[styles.slash, { color: palette.ink }]}>/</Text>
              </Pressable>
            ) : code && commands.length ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`All ${commands.length} commands`}
                onPress={() => setPaletteOpen(true)}
                style={[styles.pill, { backgroundColor: palette.raised }]}
              >
                <Text style={[styles.pillText, { color: palette.ink }]}>Commands</Text>
                <Text style={[styles.pillText, { color: palette.muted }]}>{commands.length}</Text>
              </Pressable>
            ) : null}
            <View style={styles.grow} />
            {(code || bot || onTranscribe) && !canSend && !busy ? (
              <Grow>
                <Round icon="mic" label={onTranscribe ? 'Talk instead of typing' : 'Record a voice note'} onPress={toggleRecording} />
              </Grow>
            ) : null}
            {canSend || busy || (!code && !bot && !running) ? (
              <Grow on={canSend || busy}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={sendLabel}
                accessibilityState={{ disabled: !canSend, busy }}
                disabled={!canSend}
                onPress={() => submit()}
                pressScale={0.9}
                style={[styles.round, { backgroundColor: canSend || busy ? palette.accent : palette.raised }]}
              >
                {busy ? <ActivityIndicator color={palette.ground} /> : <Icon name="arrow-up" size={22} color={canSend ? palette.ground : palette.muted} />}
              </Pressable>
              </Grow>
            ) : null}
            {running ? <Round icon="square" label="Stop Nova" onPress={onStop} /> : null}
          </View>
          )}
        </View>
      )}
      <CommandPalette open={palette_} commands={commands} onClose={() => setPaletteOpen(false)} onChoose={(command) => setDraft(`/${command} `)} />
    </View>
  );
}

/** Every command and skill the computer offers, searchable; choosing one starts the message with it. */
function CommandPalette({ open, commands, onClose, onChoose }: { open: boolean; commands: Command[]; onClose: () => void; onChoose: (command: string) => void }) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^\//, '');
    if (!q) return commands;
    return commands.filter((c) => c.command.toLowerCase().includes(q) || c.description.toLowerCase().includes(q));
  }, [commands, query]);
  const close = () => {
    setQuery('');
    onClose();
  };
  return (
    <Sheet open={open} onClose={close} style={[styles.palette, { paddingBottom: insets.bottom + 12, backgroundColor: palette.ground, borderColor: palette.accent }]}>
      <>
        <Text style={[type.title, { color: palette.ink }]}>Commands</Text>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={`Search ${commands.length} commands and skills`}
          placeholderTextColor={palette.muted}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Search commands"
          style={[styles.input, styles.search, { color: palette.ink, borderColor: palette.line, backgroundColor: palette.panel }]}
        />
        <FlatList showsVerticalScrollIndicator={false}
          data={shown}
          keyExtractor={(c) => c.command}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={[type.meta, { color: palette.muted }]}>No command matches.</Text>}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`/${item.command}: ${item.description}`}
              onPress={() => {
                close();
                onChoose(item.command);
              }}
              style={({ pressed }) => [styles.paletteRow, { borderColor: palette.line, opacity: pressed ? 0.7 : 1 }]}
            >
              <Text style={[type.small, { color: palette.accent, fontFamily: fonts.monoBold }]}>/{item.command}</Text>
              <Text numberOfLines={2} style={[type.meta, { color: palette.muted }]}>{item.description}</Text>
            </Pressable>
          )}
        />
      </>
    </Sheet>
  );
}

/** The live level while recording: a row of dots that grow with your voice, newest on the right. */
function Wave({ levels, active }: { levels: number[]; active: boolean }) {
  const palette = usePalette();
  const bars = [...Array<number>(Math.max(0, BARS - levels.length)).fill(0), ...levels];
  return (
    <View accessible accessibilityLabel={active ? 'Recording' : 'Writing what you said'} style={styles.wave}>
      {bars.map((value, i) => (
        <View
          key={i}
          style={[styles.bar, { height: 5 + Math.round(value * 15), backgroundColor: value > 0.08 ? palette.ink : palette.muted }]}
        />
      ))}
    </View>
  );
}

/** A round tool button in the composer's bottom row. */
function Round({ icon, label, expanded, disabled, onPress }: { icon: IconName; label: string; expanded?: boolean; disabled?: boolean; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={expanded === undefined ? { disabled } : { expanded, disabled }}
      disabled={disabled}
      onPress={onPress}
      pressScale={0.9}
      style={[styles.round, { backgroundColor: palette.raised }]}
    >
      <Icon name={icon} size={20} color={palette.ink} />
    </Pressable>
  );
}

function MenuButton({ label, onPress }: { label: string; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.menuButton}>
      <Text style={[type.small, { color: palette.ink }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 12, paddingTop: 8, gap: 8 },
  grow: { flex: 1 },
  // One rounded box: the message on top, the tool row beneath it.
  box: { borderWidth: 1, borderRadius: radius.card, paddingHorizontal: 8, paddingTop: 6, paddingBottom: 8, gap: 4 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: radius.pill },
  slash: { fontFamily: fonts.monoMedium, fontSize: 18 },
  pillText: { fontFamily: fonts.mono, fontSize: 13 },
  suggestions: { borderWidth: 1, borderRadius: radius.plate, overflow: 'hidden' },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 12 },
  chips: { gap: 8 },
  chip: { borderWidth: 1, borderRadius: radius.pill, minHeight: 34, paddingHorizontal: 14, justifyContent: 'center' },
  attachments: { flexDirection: 'row', gap: 8 },
  attachment: { width: 56, height: 56, borderWidth: 1, borderRadius: radius.field, overflow: 'hidden' },
  remove: { position: 'absolute', top: 3, right: 3, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  menu: { borderWidth: 1, borderRadius: radius.plate, overflow: 'hidden' },
  menuButton: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  note: { paddingHorizontal: 2 },
  wave: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4, height: 44, overflow: 'hidden' },
  bar: { width: 5, borderRadius: 3 },
  stopMark: { width: 16, height: 16, borderRadius: 4 },
  input: { paddingHorizontal: 10, paddingVertical: 10, fontFamily: fonts.mono, fontSize: 16, minHeight: 48, maxHeight: 160 },
  palette: { position: 'absolute', left: 0, right: 0, bottom: 0, top: '15%', borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, paddingHorizontal: 18, paddingTop: 6, gap: 10 },
  search: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 16 },
  paletteRow: { borderBottomWidth: 1, minHeight: 52, paddingVertical: 8, justifyContent: 'center', gap: 2 },
});
