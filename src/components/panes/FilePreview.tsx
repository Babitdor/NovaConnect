import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import type { Computer } from '../../lib/api';
import { deleteLibraryFile, readLibraryFile } from '../../lib/bots';
import type { LibraryFile } from '../../lib/bots';
import { b64d } from '../../lib/crypto';
import * as Haptics from '../../lib/haptics';
import { fileType, parseDelimited, savedWhen, TEXT_KINDS } from '../../lib/library';
import type { FileKind } from '../../lib/library';
import { fonts, radius, type, usePalette } from '../../lib/theme';
import { Viewer } from '../chat/ImageView';
import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { Markdown } from '../Markdown';
import { Pressable } from '../Press';
import { Button, IconButton, Strike } from '../ui';

export const KIND_ICON: Record<FileKind, IconName> = {
  image: 'image',
  markdown: 'book-open',
  table: 'grid',
  json: 'code',
  html: 'globe',
  code: 'code',
  text: 'file-text',
  audio: 'music',
  video: 'film',
  pdf: 'file',
  document: 'file-text',
  archive: 'archive',
  other: 'file',
};

// What the phone draws in full; past these it says so and offers to share the rest.
const SHOWN_CHARS = 100_000;
const SHOWN_LINES = 3_000;
const SHOWN_ROWS = 500;

export const fileSize = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

const baseName = (name: string) => name.split('/').pop() ?? name;

/** A copy in the phone's cache, for sharing or playing. */
async function cached(name: string, data: string): Promise<string> {
  const file = new File(Paths.cache, `library-${baseName(name).replace(/[^\w.-]+/g, '_')}`);
  await file.write(data, { encoding: 'base64' });
  return file.uri;
}

/**
 * One Library file, full screen inside the Files tab. Images, Markdown, tables,
 * JSON, code and sound show here, shaped for a phone; video, PDFs and office
 * documents open in an app on the phone that can show them.
 */
export function FilePreview({ computer, botId, file, onClose, onDeleted }: { computer: Computer; botId: string; file: LibraryFile; onClose: () => void; onDeleted: () => void }) {
  const palette = usePalette();
  const { kind, mime, label } = fileType(file.name);
  const inApp = kind === 'image' || kind === 'audio' || TEXT_KINDS.has(kind);
  const [data, setData] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(inApp);
  const name = baseName(file.name);

  // The file comes over the relay in pieces; anything shown in the app is read at once.
  useEffect(() => {
    if (!inApp) return;
    let live = true;
    readLibraryFile(computer, botId, file.name)
      .then((read) => live && setData(read))
      .catch((err) => live && setError(err instanceof Error ? err.message : String(err)))
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [computer, botId, file.name, inApp]);

  /** Hands the file to another app: a viewer, a browser, Drive, a chat. */
  const share = async () => {
    Haptics.selectionAsync().catch(() => {});
    setError('');
    setBusy(true);
    try {
      const bytes = data ?? (await readLibraryFile(computer, botId, file.name));
      if (!data) setData(bytes);
      if (!(await Sharing.isAvailableAsync())) throw new Error('This phone cannot hand files to other apps.');
      await Sharing.shareAsync(await cached(file.name, bytes), { mimeType: mime, dialogTitle: name });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    Alert.alert(`Delete ${name}?`, "It is removed from the bot's Library on the computer.", [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          deleteLibraryFile(computer, botId, file.name).then(
            () => {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              onDeleted();
            },
            (err) => setError(err instanceof Error ? err.message : String(err)),
          );
        },
      },
    ]);

  return (
    <View style={styles.fill}>
      <View style={[styles.head, { borderColor: palette.line }]}>
        <IconButton icon="arrow-left" label="Back to the files" onPress={onClose} />
        <View style={styles.grow}>
          <Text numberOfLines={1} ellipsizeMode="middle" style={[type.small, { color: palette.ink, fontFamily: fonts.monoMedium }]}>
            {name}
          </Text>
          <Text numberOfLines={1} style={[type.meta, { color: palette.muted }]}>
            {`${label} · ${fileSize(file.size)} · ${savedWhen(file.modified)}`}
          </Text>
        </View>
        <IconButton icon="share-2" label={`Share ${name}`} onPress={() => void share()} disabled={busy} />
        <IconButton icon="trash-2" label={`Delete ${name}`} tone="proof" onPress={remove} />
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={[type.small, styles.error, { color: palette.proof }]}>
          {error}
        </Text>
      ) : null}
      {busy && inApp && !data ? (
        <View style={styles.center}>
          <ActivityIndicator color={palette.accent} />
          <Text style={[type.meta, { color: palette.muted }]}>{`Getting ${fileSize(file.size)} from NovaDesk…`}</Text>
        </View>
      ) : data !== null && inApp ? (
        <Body kind={kind} name={file.name} data={data} />
      ) : !inApp ? (
        <Elsewhere kind={kind} label={label} busy={busy} onOpen={() => void share()} />
      ) : null}
    </View>
  );
}

function Body({ kind, name, data }: { kind: FileKind; name: string; data: string }) {
  const text = useMemo(() => (TEXT_KINDS.has(kind) ? new TextDecoder().decode(b64d(data)) : ''), [kind, data]);
  const pad = { paddingBottom: 24 };
  switch (kind) {
    case 'image':
      return <ImageBody uri={`data:${fileType(name).mime};base64,${data}`} />;
    case 'audio':
      return <AudioBody name={name} data={data} />;
    case 'markdown':
      return <MarkdownBody text={text} pad={pad} />;
    case 'table':
      return <TableBody text={text} separator={name.toLowerCase().endsWith('.tsv') ? '\t' : ','} pad={pad} />;
    case 'json':
      return <CodeBody text={pretty(text)} pad={pad} />;
    case 'html':
      return <CodeBody text={text} pad={pad} note="The page is shown as its source. Share it to open it in a browser." />;
    case 'text':
      return <CodeBody text={text} pad={pad} wrapped />;
    default:
      return <CodeBody text={text} pad={pad} />;
  }
}

const pretty = (text: string) => {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text; // not valid JSON: shown as written
  }
};

/** The image, fitted to the screen at its own shape; a tap opens it full screen to pinch and pan. */
function ImageBody({ uri }: { uri: string }) {
  const palette = usePalette();
  const { height } = useWindowDimensions();
  const [shape, setShape] = useState(1);
  const [zoom, setZoom] = useState(false);
  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Strike>
        <Pressable accessibilityRole="imagebutton" accessibilityLabel="Open the image full screen" onPress={() => setZoom(true)} style={[styles.frame, { borderColor: palette.line, backgroundColor: palette.screen }]}>
          <Image
            source={{ uri }}
            style={{ width: '100%', aspectRatio: shape, maxHeight: height * 0.7 }}
            contentFit="contain"
            onLoad={(event) => event.source.width && event.source.height && setShape(event.source.width / event.source.height)}
          />
        </Pressable>
      </Strike>
      <View style={styles.hint}>
        <Icon name="maximize-2" size={14} color={palette.muted} />
        <Text style={[type.meta, { color: palette.muted }]}>Tap to see it full screen and pinch to zoom.</Text>
      </View>
      <Viewer uri={uri} open={zoom} onClose={() => setZoom(false)} />
    </ScrollView>
  );
}

/** Markdown as it reads, or as it was written. */
function MarkdownBody({ text, pad }: { text: string; pad: object }) {
  const [source, setSource] = useState(false);
  return (
    <View style={styles.fill}>
      <Toolbar>
        <Toggle label="Preview" on={!source} onPress={() => setSource(false)} />
        <Toggle label="Source" on={source} onPress={() => setSource(true)} />
      </Toolbar>
      {source ? (
        <CodeBody text={text} pad={pad} wrapped />
      ) : (
        <ScrollView contentContainerStyle={[styles.body, pad]}>
          <Strike>
            <Markdown text={clip(text).shown} />
          </Strike>
          <Clipped text={text} />
        </ScrollView>
      )}
    </View>
  );
}

const clip = (text: string) => {
  let shown = text.length > SHOWN_CHARS ? text.slice(0, SHOWN_CHARS) : text;
  const lines = shown.split('\n');
  if (lines.length > SHOWN_LINES) shown = lines.slice(0, SHOWN_LINES).join('\n');
  return { shown, cut: shown.length < text.length };
};

function Clipped({ text }: { text: string }) {
  const palette = usePalette();
  return clip(text).cut ? <Text style={[type.meta, { color: palette.muted }]}>The rest is too long for the phone. Share the file to read all of it.</Text> : null;
}

/**
 * Code and text in mono. Unwrapped, each line keeps its shape, numbered, and
 * the page scrolls sideways; wrapped, long lines fold to the screen.
 */
function CodeBody({ text, pad, wrapped = false, note }: { text: string; pad: object; wrapped?: boolean; note?: string }) {
  const palette = usePalette();
  const [wrap, setWrap] = useState(wrapped);
  const { shown } = clip(text);
  const lines = shown.split('\n');
  return (
    <View style={styles.fill}>
      <Toolbar>
        <Text style={[type.meta, styles.grow, { color: palette.muted }]}>{`${lines.length} line${lines.length === 1 ? '' : 's'}`}</Text>
        <Toggle label="Wrap" on={wrap} onPress={() => setWrap((value) => !value)} />
      </Toolbar>
      <ScrollView contentContainerStyle={[styles.body, pad]}>
        {note ? <Text style={[type.meta, { color: palette.muted }]}>{note}</Text> : null}
        <View style={[styles.code, { borderColor: palette.line, backgroundColor: palette.screen }]}>
          {wrap ? (
            <Text selectable style={[styles.mono, styles.codePad, { color: palette.ink }]}>
              {shown}
            </Text>
          ) : (
            <View style={styles.codeRow}>
              <Text style={[styles.mono, styles.gutter, { color: palette.muted, borderColor: palette.line }]}>{lines.map((_, i) => i + 1).join('\n')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.codePad}>
                <Text selectable style={[styles.mono, { color: palette.ink }]}>
                  {shown}
                </Text>
              </ScrollView>
            </View>
          )}
        </View>
        <Clipped text={text} />
      </ScrollView>
    </View>
  );
}

/** A CSV or TSV as a grid: the first row as headings, columns sized to what they hold, sideways scrolling. */
function TableBody({ text, separator, pad }: { text: string; separator: string; pad: object }) {
  const palette = usePalette();
  const rows = useMemo(() => parseDelimited(text, separator, SHOWN_ROWS + 1), [text, separator]);
  const columns = Math.max(0, ...rows.map((row) => row.length));
  const widths = useMemo(
    () =>
      Array.from({ length: columns }, (_, c) => {
        const longest = Math.max(1, ...rows.slice(0, 100).map((row) => (row[c] ?? '').length));
        return Math.min(240, Math.max(72, longest * 7.5 + 24));
      }),
    [rows, columns],
  );
  if (!rows.length) return <CodeBody text={text} pad={pad} wrapped />;
  const [head, ...body] = rows.slice(0, SHOWN_ROWS);
  return (
    <View style={styles.fill}>
      <Toolbar>
        <Text style={[type.meta, { color: palette.muted }]}>{`${body.length}${rows.length > SHOWN_ROWS ? '+' : ''} rows · ${columns} columns`}</Text>
      </Toolbar>
      <ScrollView contentContainerStyle={[styles.body, pad]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <Strike style={[styles.table, { borderColor: palette.line }]}>
            {[head, ...body].map((row, r) => (
              <View key={r} style={[styles.tableRow, { backgroundColor: r === 0 ? palette.raised : r % 2 ? 'transparent' : palette.panel, borderColor: palette.line }]}>
                {widths.map((width, c) => (
                  <Text
                    key={c}
                    numberOfLines={r === 0 ? 2 : 3}
                    selectable
                    style={[type.meta, styles.cell, { width, color: r === 0 ? palette.accent : palette.ink, fontFamily: r === 0 ? fonts.monoMedium : fonts.mono }]}
                  >
                    {row[c] ?? ''}
                  </Text>
                ))}
              </View>
            ))}
          </Strike>
        </ScrollView>
        {rows.length > SHOWN_ROWS ? <Text style={[type.meta, { color: palette.muted }]}>{`The first ${SHOWN_ROWS} rows. Share the file to see them all.`}</Text> : null}
      </ScrollView>
    </View>
  );
}

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Sound: written to the phone's cache once, then played here with a scrubber. */
function AudioBody({ name, data }: { name: string; data: string }) {
  const [uri, setUri] = useState<string | null>(null);
  const [error, setError] = useState('');
  const palette = usePalette();
  useEffect(() => {
    let live = true;
    cached(name, data).then(
      (path) => live && setUri(path),
      (err) => live && setError(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      live = false;
    };
  }, [name, data]);
  if (error) return <Text style={[type.small, styles.error, { color: palette.proof }]}>{error}</Text>;
  return uri ? <Player uri={uri} /> : <ActivityIndicator style={styles.center} color={palette.accent} />;
}

function Player({ uri }: { uri: string }) {
  const palette = usePalette();
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  const [width, setWidth] = useState(1);
  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
  }, []);
  const duration = status.duration || 0;
  const share = duration ? Math.min(1, status.currentTime / duration) : 0;
  const toggle = () => {
    Haptics.selectionAsync().catch(() => {});
    if (status.playing) player.pause();
    else {
      if (duration && status.currentTime >= duration - 0.25) void player.seekTo(0);
      player.play();
    }
  };
  return (
    <View style={styles.body}>
      <Strike style={[styles.player, { borderColor: palette.line, backgroundColor: palette.panel }]}>
        <Icon name="music" size={40} color={palette.accent} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={status.playing ? 'Pause' : 'Play'}
          onPress={toggle}
          pressScale={0.9}
          style={[styles.play, { backgroundColor: palette.accent }]}
        >
          <Icon name={status.playing ? 'pause' : 'play'} size={30} color={palette.ground} />
        </Pressable>
        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel={`At ${clock(status.currentTime)} of ${clock(duration)}`}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width || 1)}
          onPress={(event) => duration && void player.seekTo((event.nativeEvent.locationX / width) * duration)}
          pressScale={1}
          style={styles.track}
        >
          <View style={[styles.rail, { backgroundColor: palette.line }]}>
            <View style={[styles.done, { width: `${share * 100}%`, backgroundColor: palette.accent }]} />
          </View>
        </Pressable>
        <View style={styles.times}>
          <Text style={[type.meta, { color: palette.muted }]}>{clock(status.currentTime)}</Text>
          <Text style={[type.meta, { color: palette.muted }]}>{status.isLoaded ? clock(duration) : '…'}</Text>
        </View>
      </Strike>
    </View>
  );
}

/** Video, PDFs, office documents and archives: what it is, and a way to open it in an app that can show it. */
function Elsewhere({ kind, label, busy, onOpen }: { kind: FileKind; label: string; busy: boolean; onOpen: () => void }) {
  const palette = usePalette();
  return (
    <View style={styles.center}>
      <Strike style={[styles.elsewhere, { borderColor: palette.line, backgroundColor: palette.panel }]}>
        <Icon name={KIND_ICON[kind]} size={48} color={palette.accent} />
        <Text style={[type.title, { color: palette.ink, textAlign: 'center' }]}>{label}</Text>
        <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>
          {kind === 'archive' ? 'Open it with a files app on the phone to see what is inside.' : 'NovaConnect hands it to an app on your phone that can show it.'}
        </Text>
        <Button label="Open in another app" busy={busy} onPress={onOpen} />
      </Strike>
    </View>
  );
}

function Toolbar({ children }: { children: React.ReactNode }) {
  const palette = usePalette();
  return <View style={[styles.toolbar, { borderColor: palette.line }]}>{children}</View>;
}

function Toggle({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
      style={[styles.toggle, { borderColor: on ? palette.accent : palette.line, backgroundColor: on ? palette.accent : 'transparent' }]}
    >
      <Text style={[type.chip, { color: on ? palette.ground : palette.ink }]}>{label.toUpperCase()}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 6, borderBottomWidth: 1 },
  error: { paddingHorizontal: 14, paddingTop: 8 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  body: { padding: 14, gap: 12 },
  frame: { borderWidth: 1, borderRadius: radius.plate, overflow: 'hidden' },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1 },
  toggle: { borderWidth: 1, borderRadius: radius.pill, minHeight: 36, paddingHorizontal: 14, justifyContent: 'center' },
  code: { borderWidth: 1, borderRadius: radius.field, overflow: 'hidden' },
  codeRow: { flexDirection: 'row' },
  codePad: { padding: 12 },
  gutter: { textAlign: 'right', paddingVertical: 12, paddingHorizontal: 8, borderRightWidth: 1, minWidth: 40 },
  mono: { fontFamily: fonts.mono, fontSize: 12.5, lineHeight: 19 },
  table: { borderWidth: 1, borderRadius: radius.field, overflow: 'hidden' },
  tableRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  cell: { paddingHorizontal: 10, paddingVertical: 8 },
  player: { borderWidth: 1, borderRadius: radius.card, padding: 24, gap: 18, alignItems: 'center' },
  play: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  track: { alignSelf: 'stretch', minHeight: 44, justifyContent: 'center' },
  rail: { height: 6, borderRadius: 3, overflow: 'hidden' },
  done: { height: 6 },
  times: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'space-between' },
  elsewhere: { borderWidth: 1, borderRadius: radius.card, padding: 24, gap: 14, alignItems: 'center', alignSelf: 'stretch' },
});
