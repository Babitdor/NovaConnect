import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Bubble } from '../../components/Bubble';
import { Markdown } from '../../components/Markdown';
import { Button, Chip, HeaderButton, LiveDot } from '../../components/ui';
import { interruptTask, readAll, respondApproval, sendMessage } from '../../lib/api';
import type { Approval, Message } from '../../lib/api';
import { usePresence } from '../../lib/presence';
import { useSession } from '../../lib/session';
import { fonts, type, usePalette } from '../../lib/theme';
import { useHostError } from '../../lib/useHostError';
import { usePoll } from '../../lib/usePoll';

const WORKING: Message = { role: 'notice', text: 'Nova is working…' };

/** One session's conversation, live, with a composer. */
export default function Session() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { id, title: initialTitle } = useLocalSearchParams<{ id: string; title?: string }>();
  const { computer, host, identity } = useSession();
  const presence = usePresence(computer, identity);
  const { error, fail, clear } = useHostError();
  const [messages, setMessages] = useState<Message[]>([]);
  // Entries at or past this index arrived while the screen was open: they strike in.
  const [strikeFrom, setStrikeFrom] = useState(Number.MAX_SAFE_INTEGER);
  const [title, setTitle] = useState(initialTitle || (host === 'NovaCode CLI' ? 'NovaCode CLI' : 'Session'));
  const [running, setRunning] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [answering, setAnswering] = useState('');
  const list = useRef<FlatList<Message>>(null);
  const pinned = useRef(true); // follow new messages only while the reader is at the end
  const signature = useRef('');
  const count = useRef(0);

  const refresh = useCallback(async () => {
    if (!computer || !id) return;
    try {
      const transcript = await readAll(computer, id);
      clear();
      setRunning(transcript.state === 'running');
      setApprovals(transcript.approvals ?? []);
      if (transcript.title) setTitle(transcript.title);
      const next = JSON.stringify(transcript.messages);
      if (next !== signature.current) {
        signature.current = next; // an unchanged transcript is not re-rendered
        // First load: all history, drawn still. Later: only entries past the old count strike;
        // a reply that grows in place (streaming) keeps its index and never re-strikes.
        setStrikeFrom(count.current || transcript.messages.length);
        count.current = transcript.messages.length;
        setMessages(transcript.messages);
      }
    } catch (err) {
      await fail(err);
    } finally {
      setLoaded(true);
    }
  }, [computer, id, fail, clear]);

  usePoll(refresh, 2000, !!computer && !!id);

  const pull = useCallback(async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }, [refresh]);

  const send = useCallback(async () => {
    const text = draft.trim();
    if (!text || !computer || !id) return;
    setSending(true);
    try {
      await sendMessage(computer, id, text);
      setDraft('');
      pinned.current = true;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      await refresh();
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      await fail(err); // the draft stays, so nothing typed is lost
    } finally {
      setSending(false);
    }
  }, [draft, computer, id, refresh, fail]);

  const stop = useCallback(async () => {
    if (!computer || !id) return;
    try {
      await interruptTask(computer, id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      await refresh();
    } catch (err) {
      await fail(err);
    }
  }, [computer, id, refresh, fail]);

  const answer = useCallback(
    async (approval: Approval, approve: boolean) => {
      if (!computer || !id) return;
      setAnswering(approval.id);
      try {
        await respondApproval(computer, id, approval.id, approve);
        Haptics.notificationAsync(
          approve ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning,
        ).catch(() => {});
        setApprovals((list) => list.filter((item) => item.id !== approval.id));
        await refresh();
      } catch (err) {
        await fail(err);
      } finally {
        setAnswering('');
      }
    },
    [computer, id, refresh, fail],
  );

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    pinned.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 80;
  };

  const offline = presence ? presence.state !== 'open' || !presence.hostOnline : false;
  const status = error || offline ? 'fault' : running ? 'live' : 'idle';
  const where = presence
    ? presence.state === 'open'
      ? presence.hostOnline
        ? 'online'
        : 'offline'
      : presence.state === 'refused'
        ? 'unpaired'
        : 'reconnecting'
    : null;
  const data = running ? [...messages, WORKING] : messages;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: palette.ground }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      <Stack.Screen
        options={{
          title,
          headerRight: () => (
            <View style={styles.headerRight}>
              {running && host === 'NovaDesk' ? <HeaderButton label="Stop" tone="proof" onPress={stop} /> : null}
              <HeaderButton label="Settings" onPress={() => router.push('/settings')} />
            </View>
          ),
        }}
      />
      <View style={[styles.statusRow, { borderColor: palette.line }]} accessibilityLiveRegion="polite">
        <LiveDot state={status} />
        <Text style={[type.meta, { color: error ? palette.proof : palette.muted, flex: 1 }]} numberOfLines={1}>
          {error
            ? `${error} Retrying…`
            : offline
              ? `${computer?.name ?? 'The computer'} is ${where}.`
              : running
                ? 'Nova is working'
                : `${computer?.name ?? host ?? 'Host'} · ${messages.length} messages`}
        </Text>
        {where ? <Chip label={where} tone={where === 'online' ? 'live' : 'proof'} /> : null}
      </View>
      <FlatList
        ref={list}
        data={data}
        keyExtractor={(_, index) => String(index)}
        renderItem={({ item, index }) => <Bubble message={item} strike={index >= strikeFrom} />}
        contentContainerStyle={styles.log}
        onScroll={onScroll}
        scrollEventThrottle={100}
        onContentSizeChange={() => {
          if (pinned.current) list.current?.scrollToEnd({ animated: true });
        }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pull} tintColor={palette.accent} colors={[palette.accent]} />}
        ListEmptyComponent={
          loaded && !error ? (
            <View style={styles.empty}>
              <Text style={[type.title, { color: palette.accent }]}>Nothing struck yet.</Text>
              <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>
                Send Nova a message to begin. Replies appear here as they are written.
              </Text>
            </View>
          ) : undefined
        }
        initialNumToRender={20}
        windowSize={11}
      />
      {approvals.map((approval) => (
        <View
          key={approval.id}
          accessibilityRole="alert"
          style={[styles.approval, { borderColor: palette.accent, backgroundColor: palette.panel }]}
        >
          <Chip label={approval.title || 'Approval needed'} strike />
          <ScrollView style={styles.approvalText} nestedScrollEnabled>
            <Markdown text={approval.text || 'Nova wants to run a tool.'} />
          </ScrollView>
          <View style={styles.approvalActions}>
            <View style={styles.approvalButton}>
              <Button
                label="Reject"
                kind="danger"
                disabled={!!answering}
                onPress={() => answer(approval, false)}
              />
            </View>
            <View style={styles.approvalButton}>
              <Button
                label="Approve"
                busy={answering === approval.id}
                disabled={!!answering}
                onPress={() => answer(approval, true)}
              />
            </View>
          </View>
        </View>
      ))}
      <View style={[styles.composer, { borderColor: palette.line, paddingBottom: insets.bottom + 8 }]}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Message Nova…"
          placeholderTextColor={palette.muted}
          multiline
          accessibilityLabel="Message"
          style={[styles.input, { color: palette.ink, borderColor: palette.line, backgroundColor: palette.panel }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send"
          accessibilityState={{ disabled: sending || !draft.trim(), busy: sending }}
          disabled={sending || !draft.trim()}
          onPress={send}
          style={({ pressed }) => [
            styles.send,
            sending || draft.trim()
              ? { backgroundColor: palette.accent, opacity: pressed ? 0.8 : 1 }
              : { borderWidth: 1, borderColor: palette.line }, // an empty die until there is text
          ]}
        >
          <Text style={[styles.sendText, { color: sending || draft.trim() ? palette.ground : palette.muted }]}>
            {sending ? '…' : 'Send'}
          </Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  headerRight: { flexDirection: 'row', alignItems: 'center' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1 },
  log: { padding: 16, gap: 12, flexGrow: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingTop: 80 },
  approval: { borderWidth: 2, marginHorizontal: 12, marginBottom: 8, padding: 12, gap: 8 },
  approvalText: { maxHeight: 180 },
  approvalActions: { flexDirection: 'row', gap: 8 },
  approvalButton: { flex: 1 },
  composer: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 8, borderTopWidth: 2, alignItems: 'flex-end' },
  input: { flex: 1, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontFamily: fonts.mono, fontSize: 15, minHeight: 44, maxHeight: 160 },
  send: { minHeight: 44, minWidth: 64, paddingHorizontal: 16, justifyContent: 'center', alignItems: 'center' },
  sendText: { fontFamily: fonts.monoBold, fontSize: 14 },
});
