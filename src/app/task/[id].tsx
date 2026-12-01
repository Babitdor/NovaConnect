import { router, Stack, useLocalSearchParams } from 'expo-router';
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
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Bubble } from '../../components/Bubble';
import { Unpaired, interruptTask, readAll, sendMessage } from '../../lib/api';
import type { Message } from '../../lib/api';
import { useSession } from '../../lib/session';
import { mono, usePalette } from '../../lib/theme';
import { usePoll } from '../../lib/usePoll';

/** One task's transcript, live, with a composer. */
export default function TaskScreen() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { id, title: initialTitle } = useLocalSearchParams<{ id: string; title?: string }>();
  const { pairing, host, unpair } = useSession();
  const [messages, setMessages] = useState<Message[]>([]);
  const [title, setTitle] = useState(initialTitle || (host === 'NovaCode CLI' ? 'NovaCode CLI' : 'Task'));
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const scroller = useRef<ScrollViewInstance>(null);
  const pinned = useRef(true); // follow new messages while the user is at the bottom
  const signature = useRef('');

  const fail = useCallback(
    async (err: unknown) => {
      if (err instanceof Unpaired) {
        await unpair();
        router.replace({ pathname: '/pair', params: { reason: err.message } });
      } else {
        setError((err as Error).message);
      }
    },
    [unpair],
  );

  const refresh = useCallback(async () => {
    if (!pairing || !id) return;
    try {
      const transcript = await readAll(pairing, id);
      setError('');
      setRunning(transcript.state === 'running');
      if (transcript.title) setTitle(transcript.title);
      const next = JSON.stringify(transcript.messages);
      if (next !== signature.current) {
        signature.current = next; // unchanged transcripts do not re-render
        setMessages(transcript.messages);
      }
    } catch (err) {
      await fail(err);
    }
  }, [pairing, id, fail]);

  usePoll(refresh, 2000, !!pairing && !!id);

  const send = useCallback(async () => {
    const text = draft.trim();
    if (!text || !pairing || !id) return;
    setSending(true);
    try {
      await sendMessage(pairing, id, text);
      setDraft('');
      pinned.current = true;
      await refresh();
    } catch (err) {
      await fail(err);
    } finally {
      setSending(false);
    }
  }, [draft, pairing, id, refresh, fail]);

  const stop = useCallback(async () => {
    if (!pairing || !id) return;
    try {
      await interruptTask(pairing, id);
      await refresh();
    } catch (err) {
      await fail(err);
    }
  }, [pairing, id, refresh, fail]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    pinned.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 80;
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: palette.ground }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      <Stack.Screen
        options={{
          title,
          headerRight: () =>
            running && host === 'NovaDesk' ? (
              <Pressable accessibilityRole="button" onPress={stop} style={styles.headerButton}>
                <Text style={[styles.headerButtonText, { color: palette.proof }]}>Stop</Text>
              </Pressable>
            ) : null,
        }}
      />
      <ScrollView
        ref={scroller}
        style={{ flex: 1 }}
        contentContainerStyle={styles.log}
        onScroll={onScroll}
        scrollEventThrottle={100}
        onContentSizeChange={() => {
          if (pinned.current) scroller.current?.scrollToEnd({ animated: true });
        }}
      >
        {messages.length === 0 && !error ? (
          <Text style={[styles.empty, { color: palette.muted }]}>Send Nova a message to begin.</Text>
        ) : null}
        {messages.map((message, index) => (
          <Bubble key={index} message={message} />
        ))}
        {running ? <Bubble message={{ role: 'notice', text: 'Nova is working…' }} /> : null}
        {error ? <Text style={[styles.error, { color: palette.proof }]}>{error}</Text> : null}
      </ScrollView>
      <View
        style={[
          styles.composer,
          { borderColor: palette.line, backgroundColor: palette.ground, paddingBottom: insets.bottom + 8 },
        ]}
      >
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Message Nova…"
          placeholderTextColor={palette.muted}
          multiline
          accessibilityLabel="Message"
          style={[styles.input, { color: palette.ink, borderColor: palette.line }]}
        />
        <Pressable
          accessibilityRole="button"
          disabled={sending || !draft.trim()}
          onPress={send}
          style={[styles.send, { backgroundColor: palette.accent, opacity: sending || !draft.trim() ? 0.5 : 1 }]}
        >
          <Text style={[styles.sendText, { color: palette.ground }]}>Send</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  log: { padding: 16, gap: 12 },
  empty: { fontFamily: mono, textAlign: 'center', marginTop: 48 },
  error: { fontFamily: mono, fontSize: 13 },
  composer: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 8, borderTopWidth: 2, alignItems: 'flex-end' },
  input: { flex: 1, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontFamily: mono, minHeight: 44, maxHeight: 160 },
  send: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  sendText: { fontFamily: mono, fontWeight: '600' },
  headerButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  headerButtonText: { fontFamily: mono },
});
