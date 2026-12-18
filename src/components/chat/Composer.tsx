import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { File } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Command } from '../../lib/api';
import { matchCommands } from '../../lib/items';
import { fonts, radius, type, usePalette } from '../../lib/theme';
import { newId } from '../../lib/crypto';
import { Icon } from '../Icon';
import { IconButton } from '../ui';
import { Sheet } from '../Sheet';
import { Pressable } from '../Press';

export type Attachment = { uri: string; base64: string };
export type SendMode = 'send' | 'steer' | 'queue';

const SIDE = 1280;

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
  onStop: () => void;
  shortcuts?: string[];
};

export function Composer({ host, running, elapsed = '', keyboardOpen = false, commands, busy, onSend, onStop, shortcuts = [] }: Props) {
  const palette = usePalette();
  const [draft, setDraft] = useState('');
  const [images, setImages] = useState<Attachment[]>([]);
  const [menu, setMenu] = useState(false);
  const [deskMode, setDeskMode] = useState<'steer' | 'queue'>('steer');
  const [note, setNote] = useState('');
  const [palette_, setPaletteOpen] = useState(false);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recording = useAudioRecorderState(recorder);
  const suggestions = useMemo(() => matchCommands(commands, draft.trim()), [commands, draft]);
  const code = host === 'code';
  const bot = host === 'bot';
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

  const toggleRecording = async () => {
    setNote('');
    if (recording.isRecording) {
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        await recorder.stop();
        const uri = recorder.uri;
        if (!uri) return;
        const base64 = await new File(uri).base64();
        if (await onSend(draft.trim(), { images: [], audio: base64, mode, id: newId() })) setDraft('');
      } catch {
        setNote('The voice note could not be read.');
      } finally {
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
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  };

  const cancelRecording = async () => {
    await recorder.stop();
  };

  const seconds = Math.floor((recording.durationMillis ?? 0) / 1000);
  const sendLabel = busy ? '…' : mode === 'steer' ? 'Steer' : mode === 'queue' ? 'Queue' : 'Send';

  return (
    <View style={[styles.wrap, { paddingBottom: 8 }]}>
      {suggestions.length ? (
        <View style={[styles.suggestions, { borderColor: palette.line, backgroundColor: palette.panel }]}>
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
        </View>
      ) : null}

      {!draft && !running && shortcuts.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
          {commands.length ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`All ${commands.length} commands`}
              onPress={() => setPaletteOpen(true)}
              style={[styles.chip, styles.chipRow, { borderColor: palette.accent, backgroundColor: palette.accent }]}
            >
              <Icon name="command" size={12} color={palette.ground} />
              <Text style={[type.chip, { color: palette.ground }]}>ALL</Text>
            </Pressable>
          ) : null}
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

      {running ? (
        <View style={styles.runRow}>
          {elapsed ? (
            <Text accessibilityLabel={`Working for ${elapsed}`} style={[type.chip, styles.clock, { color: palette.live, borderColor: palette.line }]}>
              {elapsed}
            </Text>
          ) : null}
          {code || bot ? (
            <Text style={[type.meta, styles.grow, { color: palette.muted }]}>{bot ? 'Working · messages wait their turn' : 'Working · messages steer Nova'}</Text>
          ) : (
            <View style={styles.segment} accessibilityRole="radiogroup">
              {(['steer', 'queue'] as const).map((value) => {
                const on = deskMode === value;
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    onPress={() => setDeskMode(value)}
                    style={[styles.segmentButton, { borderColor: on ? palette.accent : palette.line, backgroundColor: on ? palette.accent : 'transparent' }]}
                  >
                    <Text style={[type.chip, { color: on ? palette.ground : palette.ink }]}>{value.toUpperCase()}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Stop Nova"
            onPress={onStop}
            style={[styles.stop, { borderColor: palette.proof }]}
          >
            <Icon name="square" size={13} color={palette.proof} />
            <Text style={[type.chip, { color: palette.proof }]}>STOP</Text>
          </Pressable>
        </View>
      ) : null}

      {images.length ? (
        <View style={styles.attachments}>
          {images.map((image, index) => (
            <Pressable
              key={image.uri}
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
          ))}
        </View>
      ) : null}

      {menu ? (
        <View style={[styles.menu, { borderColor: palette.line, backgroundColor: palette.panel }]}>
          {Platform.OS !== 'web' ? <MenuButton label="Take a photo" onPress={() => pick(true)} /> : null}
          <MenuButton label="Choose photos" onPress={() => pick(false)} />
        </View>
      ) : null}

      {note ? <Text style={[type.meta, styles.note, { color: palette.proof }]}>{note}</Text> : null}

      {recording.isRecording ? (
        <View style={[styles.recording, { borderColor: palette.proof }]}>
          <View style={[styles.dot, { backgroundColor: palette.proof }]} />
          <Text style={[type.small, styles.grow, { color: palette.ink }]}>{`Recording ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}</Text>
          <IconButton icon="trash-2" label="Discard voice note" tone="muted" onPress={cancelRecording} />
          <Pressable accessibilityRole="button" accessibilityLabel="Send voice note" onPress={toggleRecording} style={[styles.sendIcon, { backgroundColor: palette.accent }]}>
            <Icon name="send" size={20} color={palette.ground} />
          </Pressable>
        </View>
      ) : (
        <View style={[styles.row, { borderColor: palette.line, backgroundColor: palette.panel }]}>
          {code ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Attach a photo"
              accessibilityState={{ expanded: menu }}
              onPress={() => setMenu((value) => !value)}
              pressScale={0.9}
              style={[styles.icon, { backgroundColor: palette.raised }]}
            >
              <Icon name="paperclip" size={20} color={palette.accent} />
            </Pressable>
          ) : null}
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={bot ? 'Message this bot…' : running ? (code ? 'Steer Nova…' : mode === 'queue' ? 'Queue a message…' : 'Steer the running turn…') : code ? 'Message Nova, or / for commands' : 'Message this task…'}
            placeholderTextColor={palette.muted}
            multiline
            accessibilityLabel="Message"
            style={[styles.input, { color: palette.ink }]}
          />
          {(code || bot) && !canSend ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Record a voice note" onPress={toggleRecording} pressScale={0.9} style={[styles.icon, { backgroundColor: palette.raised }]}>
              <Icon name="mic" size={20} color={palette.accent} />
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={sendLabel}
              accessibilityState={{ disabled: !canSend, busy }}
              disabled={!canSend}
              onPress={() => submit()}
              style={({ pressed }) => [
                styles.sendIcon,
                canSend || busy ? { backgroundColor: palette.accent, opacity: pressed ? 0.85 : 1 } : { backgroundColor: palette.raised },
              ]}
            >
              {busy ? <ActivityIndicator color={palette.ground} /> : <Icon name="arrow-up" size={22} color={canSend ? palette.ground : palette.muted} />}
            </Pressable>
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
        <FlatList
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
  row: { flexDirection: 'row', gap: 6, alignItems: 'flex-end', borderWidth: 1, borderRadius: 30, padding: 6 },
  suggestions: { borderWidth: 1, borderRadius: radius.plate, overflow: 'hidden' },
  suggestion: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 12 },
  chips: { gap: 8 },
  chip: { borderWidth: 1, borderRadius: radius.pill, minHeight: 34, paddingHorizontal: 14, justifyContent: 'center' },
  runRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  clock: { borderWidth: 1, borderRadius: radius.pill, minHeight: 36, paddingHorizontal: 12, textAlignVertical: 'center', lineHeight: 34, overflow: 'hidden' },
  segment: { flexDirection: 'row', gap: 6, flex: 1 },
  segmentButton: { borderWidth: 1, borderRadius: radius.pill, minHeight: 36, paddingHorizontal: 14, justifyContent: 'center' },
  stop: { borderWidth: 1, borderRadius: radius.pill, minHeight: 36, minWidth: 64, paddingHorizontal: 14, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  attachments: { flexDirection: 'row', gap: 8 },
  attachment: { width: 56, height: 56, borderWidth: 1, borderRadius: radius.field, overflow: 'hidden' },
  remove: { position: 'absolute', top: 3, right: 3, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  menu: { borderWidth: 1, borderRadius: radius.plate, overflow: 'hidden' },
  menuButton: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  note: { paddingHorizontal: 2 },
  recording: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 30, minHeight: 56, paddingHorizontal: 12 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  small: { minHeight: 36, paddingHorizontal: 10, justifyContent: 'center' },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, paddingHorizontal: 8, paddingVertical: 10, fontFamily: fonts.mono, fontSize: 15, minHeight: 44, maxHeight: 160 },
  sendIcon: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center' },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  palette: { position: 'absolute', left: 0, right: 0, bottom: 0, top: '15%', borderTopWidth: 1, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, paddingHorizontal: 18, paddingTop: 6, gap: 10 },
  search: { flex: 0 },
  paletteRow: { borderBottomWidth: 1, minHeight: 52, paddingVertical: 8, justifyContent: 'center', gap: 2 },
});
