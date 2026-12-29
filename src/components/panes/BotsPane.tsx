import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import * as Haptics from '../../lib/haptics';
import * as Linking from 'expo-linking';
import * as Speech from 'expo-speech';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardScroll } from '../KeyboardScroll';
import type { Computer } from '../../lib/api';
import {
  AVATAR,
  answerCard,
  appConnected,
  botInterrupt,
  botRows,
  botSpeech,
  cancelBot,
  connectApp,
  deleteBot,
  listBots,
  newBotChat,
  respondBot,
  sendToBot,
  setAutoApprove,
  talkToBot,
} from '../../lib/bots';
import type { Bot, Interrupt, InterruptReply, Roster, RowsPage } from '../../lib/bots';
import { emptyView, fold } from '../../lib/botView';
import { CACHE_ROWS, readCache, writeCache } from '../../lib/cache';
import type { Card, View as BotView } from '../../lib/botView';
import { rowsOf, withImageReads, withTodos } from '../../lib/items';
import type { Row } from '../../lib/items';
import { fonts, radius, type, usePalette } from '../../lib/theme';
import { useHostError } from '../../lib/useHostError';
import { useKeyboardHeight } from '../../lib/useKeyboard';
import { usePoll } from '../../lib/usePoll';
import { afterSend } from '../../lib/afterSend';
import { pieces } from '../../lib/sentences';
import { warmVoice } from '../../lib/speech';
import type { Take } from '../../lib/useVoice';
import { newId } from '../../lib/crypto';
import { onOpened, taken } from '../../lib/notify';
import { CallScreen } from './CallScreen';
import { Markdown } from '../Markdown';
import { Composer } from '../chat/Composer';
import { ApprovalSheet } from '../chat/Modes';
import type { Mode } from '../../lib/modes';
import type { Attachment } from '../chat/Composer';
import { ItemRow, ToolGroup } from '../chat/ItemRow';
import { Working } from '../chat/Working';
import { useRunClock } from '../../lib/useElapsed';
import { Button, Chip, IconButton } from '../ui';
import { BotPanel, BotEditor } from './BotPanels';
import { ComputerChip, DrawerFoot, DrawerHead, EmptyPane, PaneBar, PaneCard, useTabComputer } from './shared';
import { Sheet } from '../Sheet';
import { Pressable } from '../Press';

/** NovaDesk's Bots: a list of bots, the chosen one's chat, and its panels. */
export function BotsPane({ computers }: { computers: Computer[] }) {
  const palette = usePalette();
  const { computer, choose } = useTabComputer('bots', computers);
  const { fail } = useHostError();
  // The bots and the open one as last seen; what runs now and what waits only come live.
  type Seen = { roster: Roster; botId: string | null };
  const seenOn = (id?: string) => {
    const seen = id ? readCache<Seen>(`${id}.bots`) : null;
    return seen ? { roster: { ...seen.roster, running: [], tasks: [] }, botId: seen.botId } : null;
  };
  const [roster, setRoster] = useState<Roster | null>(() => seenOn(computer?.id)?.roster ?? null);
  const [botId, setBotId] = useState<string | null>(() => seenOn(computer?.id)?.botId ?? null);
  const [drawer, setDrawer] = useState(false);
  const [panel, setPanel] = useState(false);
  const [editing, setEditing] = useState<Partial<Bot> | null>(null);
  const [call, setCall] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  // The bot a tapped notification asked for, on another computer.
  const [wanted, setWanted] = useState<string | null>(null);
  const [shownFor, setShownFor] = useState(computer?.id);
  if (shownFor !== computer?.id) {
    setShownFor(computer?.id);
    const seen = seenOn(computer?.id);
    setRoster(seen?.roster ?? null);
    setBotId(wanted ?? seen?.botId ?? null);
    setWanted(null);
    setUnsupported(false);
  }
  useEffect(() => {
    if (computer && roster && botId) writeCache(`${computer.id}.bots`, { roster, botId });
  }, [computer, roster, botId]);

  useEffect(
    () =>
      onOpened((opened) => {
        if (opened.tab !== 'bots' || !computers.some((c) => c.id === opened.computer)) return;
        taken();
        if (opened.computer === computer?.id) setBotId(opened.item ?? null);
        else {
          setWanted(opened.item ?? null);
          choose(opened.computer);
        }
      }),
    [computers, computer, choose],
  );

  const load = useCallback(async () => {
    if (!computer) return;
    try {
      const next = await listBots(computer);
      setRoster(next);
      setBotId((current) => (current && next.bots.some((b) => b.id === current) ? current : (next.bots.find((b) => b.primary)?.id ?? next.bots[0]?.id ?? null)));
    } catch (err) {
      // A NovaDesk from before phone Bots refuses the tool by name.
      if (err instanceof Error && /not available|Unknown tool|bots_list/i.test(err.message)) setUnsupported(true);
      else fail(err);
    }
  }, [computer, fail]);
  usePoll(load, 3000, !!computer && !unsupported);

  if (!computer) return <EmptyPane title="NovaBots, in your pocket." body="Pair NovaDesk to talk to its bots from here." />;
  if (unsupported) {
    return (
      <View style={styles.center}>
        <Text style={[type.title, { color: palette.accent, textAlign: 'center' }]}>Update NovaDesk</Text>
        <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>This NovaDesk is too old for Bots on the phone. Update it to 0.18 or later.</Text>
      </View>
    );
  }

  const bot = roster?.bots.find((b) => b.id === botId) ?? null;
  const running = !!bot && !!roster?.running.includes(bot.id);
  const needsYou = (id: string) => !!roster?.tasks.some((t) => t.botId === id && t.state === 'needs_input');

  return (
    <View style={styles.fill}>
      <PaneBar
        title={bot?.name ?? 'NovaBots'}
        leading={<IconButton icon="menu" label="NovaBots" onPress={() => setDrawer(true)} />}
        actions={
          bot ? (
            <>
              {bot.kind === 'agent' ? (
                <>
                  <IconButton icon="phone" label="Call this bot" onPress={() => setCall(true)} />
                </>
              ) : null}
              <IconButton icon="more-horizontal" label="Bot details" onPress={() => setPanel(true)} />
            </>
          ) : null
        }
      >
        <View style={styles.titleRow}>
          {bot ? <Avatar bot={bot} /> : null}
          <Text numberOfLines={1} style={[type.meta, styles.grow, { color: palette.muted }]}>
            {bot ? (running ? 'working' : bot.kind === 'room' ? `${bot.members.length} members` : 'idle') : 'No bot'}
          </Text>
        </View>
        <ComputerChip computer={computer} computers={computers} onChoose={choose} />
      </PaneBar>
      <PaneCard>
      {bot && roster ? (
        <BotChat key={`${computer.id}:${bot.id}:${bot.generation}`} computer={computer} bot={bot} running={running} call={call} onEndCall={() => setCall(false)} onChanged={load} onError={fail} />
      ) : (
        <View style={styles.center}>
          {roster ? <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>No bots yet.</Text> : null}
          <Button label="Make a bot" onPress={() => setEditing({ kind: 'agent', avatarShape: 'blob', avatarColor: 'blue', members: [] })} />
        </View>
      )}
      </PaneCard>
      <BotDrawer
        open={drawer}
        roster={roster}
        current={botId}
        computer={computer}
        needsYou={needsYou}
        onClose={() => setDrawer(false)}
        onSelect={(id) => {
          setBotId(id);
          setDrawer(false);
        }}
        onNew={(room) => {
          setDrawer(false);
          setEditing(room ? { kind: 'room', avatarShape: 'cloud', avatarColor: 'gray', members: [] } : { kind: 'agent', avatarShape: 'blob', avatarColor: 'blue', members: [] });
        }}
        onEdit={(b) => {
          setDrawer(false);
          setEditing(b);
        }}
        onChanged={load}
      />
      {bot && roster ? <BotPanel key={bot.id} open={panel} onClose={() => setPanel(false)} computer={computer} bot={bot} roster={roster} onChanged={load} onEdit={() => { setPanel(false); setEditing(bot); }} /> : null}
      <BotEditor
        draft={editing}
        computer={computer}
        roster={roster}
        onClose={() => setEditing(null)}
        onSaved={async (saved) => {
          setEditing(null);
          setBotId(saved.id);
          await load();
        }}
      />
    </View>
  );
}

/** The bot's avatar, as a colour dot (the shapes stay on NovaDesk). */
export function Avatar({ bot, size = 14 }: { bot: Pick<Bot, 'avatarColor' | 'kind'>; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: bot.kind === 'room' ? 2 : size / 2, backgroundColor: AVATAR[bot.avatarColor] ?? AVATAR.gray }} />;
}

/** Text a voice can read: no code, links or markdown marks. */
function spoken(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>|~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// A bot has only an on/off auto-approve, so its hand button offers two of the four.
const BOT_APPROVAL = [
  { id: 'manual', label: 'Manual', detail: "Ask before this bot's tool and app requests run." },
  { id: 'auto', label: 'Auto', detail: "Approve this bot's tool and app requests automatically." },
];

function BotChat({
  computer,
  bot,
  running,
  call,
  onEndCall,
  onChanged,
  onError,
}: {
  computer: Computer;
  bot: Bot;
  running: boolean;
  call: boolean;
  onEndCall: () => void;
  onChanged: () => Promise<void>;
  onError: (error: unknown) => void;
}) {
  const palette = usePalette();
  const keyboard = useKeyboardHeight();
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [savingApproval, setSavingApproval] = useState(false);
  const approval: Mode | undefined =
    bot.kind === 'agent' ? { id: 'approval', label: 'Permissions', scope: 'session', value: bot.autoApprove ? 'auto' : 'manual', options: BOT_APPROVAL } : undefined;
  // The chat as last seen draws first; cards (approvals, questions) only come live.
  const cacheKey = `${computer.id}.bot.${bot.id}.${bot.generation}`;
  const [view, setView] = useState<BotView>(() => ({ ...emptyView(), items: readCache<BotView['items']>(cacheKey) ?? [] }));
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (loaded) writeCache(cacheKey, view.items.slice(-CACHE_ROWS));
  }, [loaded, cacheKey, view.items]);
  const [interrupt, setInterrupt] = useState<Interrupt | null>(null);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState('');
  const count = useRef(0);
  const list = useRef<FlatList<Row>>(null);
  const rows = useMemo(() => rowsOf(withImageReads(withTodos(view.items), `bot:${bot.id}`)), [view.items, bot.id]);
  const elapsed = useRunClock(running);
  // Follow new rows unless the reader scrolled up, as Conversation does. The list
  // learns a new row's height a frame after it reports the change, so the scroll
  // waits for it, once per burst.
  // ponytail: no jump-to-latest button here; sending or scrolling down follows again.
  const follow = useRef(true);
  const lastY = useRef(0);
  const lastHeight = useRef(0);
  const scrolling = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toEnd = useCallback(() => {
    if (!follow.current || scrolling.current) return;
    scrolling.current = setTimeout(() => {
      scrolling.current = null;
      if (follow.current) list.current?.scrollToEnd({ animated: false });
    }, 60);
  }, []);
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const y = contentOffset.y;
    if (contentSize.height - y - layoutMeasurement.height < 80) follow.current = true;
    else if (y < lastY.current - 4 && contentSize.height >= lastHeight.current) follow.current = false;
    lastY.current = y;
    lastHeight.current = contentSize.height;
  };
  useEffect(() => () => {
    if (scrolling.current) clearTimeout(scrolling.current);
  }, []);

  // Rows only append within a chat, so each poll asks from the count it holds.
  // ponytail: fold copies the item list per row, fine for hundreds of rows.
  const pullOnce = useCallback(async () => {
    try {
      // Every page first, then one fold: drawing page by page replayed the whole
      // chat on each launch, a few rows at a time.
      const start = count.current;
      const got: RowsPage['rows'] = [];
      let offset: number | null = start;
      while (offset != null) {
        const page: RowsPage = await botRows(computer, bot.id, offset);
        if (page.generation != null && page.generation !== bot.generation) return; // a new chat: the pane remounts
        got.push(...page.rows);
        offset = page.nextOffset;
      }
      // The first pull is the whole chat: it replaces the cached copy rather than adding to it.
      if (got.length || start === 0) setView((current) => got.reduce((v, entry, i) => fold(v, entry, start + i), start === 0 ? emptyView() : current));
      count.current = start + got.length;
      setInterrupt(await botInterrupt(computer, bot.id));
      setLoaded(true);
    } catch (err) {
      onError(err);
    }
  }, [computer, bot.id, bot.generation, onError]);
  // One pull at a time: two overlapping ones read the same count and fold the same rows twice
  // (a doubled reply or prompt), so each waits for the one before it.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pull = useCallback(() => {
    const run = queue.current.then(() => pullOnce());
    queue.current = run.catch(() => {});
    return run;
  }, [pullOnce]);
  // In a call the reply is waited for, so look often.
  usePoll(pull, call ? 700 : running ? 1500 : 4000);

  // Call: the bot's new replies are read aloud, one after another.
  const heard = useRef<number | null>(null);
  const voice = useRef(Promise.resolve());
  const saying = useRef(0);
  const [speaking, setSpeaking] = useState(false);
  // A turn the user spoke is on its way to the bot; the call does not listen until it has answered.
  const [awaiting, setAwaiting] = useState(false);
  useEffect(() => {
    if (!call || !loaded) {
      heard.current = null;
      hush();
      return;
    }
    if (heard.current === null) heard.current = view.items.length;
    const fresh = view.items.slice(heard.current).filter((item) => item.kind === 'assistant' && (!item.author || item.author === bot.name));
    heard.current = view.items.length;
    for (const item of fresh) {
      const text = spoken(item.kind === 'assistant' ? item.text : '');
      if (!text) continue;
      saying.current += 1;
      setSpeaking(true);
      setAwaiting(false);
      voice.current = voice.current
        .then(() => say(computer, bot.id, text))
        .catch(() => {})
        .finally(() => {
          saying.current -= 1;
          if (saying.current === 0) setSpeaking(false);
        });
    }
  }, [call, loaded, view.items, computer, bot.id, bot.name]);

  const deliver = useCallback(
    async (text: string, extra: { images: Attachment[]; audio?: Take; id?: string }) => {
      setSending(true);
      setNote('');
      try {
        if (extra.audio) await talkToBot(computer, bot.id, extra.audio, text, extra.id);
        else await sendToBot(computer, bot.id, text, call, extra.id);
        void afterSend(async () => {
          await Promise.all([pull(), onChanged()]);
          follow.current = true;
          list.current?.scrollToEnd({ animated: true });
        });
        return true;
      } catch (err) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        setNote(err instanceof Error ? err.message : String(err));
        return false;
      } finally {
        setSending(false);
      }
    },
    [computer, bot.id, call, pull, onChanged],
  );

  // The call hears the user when it has no one else to wait for: a turn that ended
  // without a spoken reply (the bot stayed silent) or took too long frees it again.
  const sawRunning = useRef(false);
  useEffect(() => {
    if (!awaiting) {
      sawRunning.current = false;
      return;
    }
    if (running) sawRunning.current = true;
    else if (sawRunning.current) {
      sawRunning.current = false;
      void pull().then(() => setTimeout(() => setAwaiting(false), 1500));
    }
  }, [awaiting, running, pull]);
  useEffect(() => {
    if (!awaiting) return;
    const timer = setTimeout(() => setAwaiting(false), 120_000);
    return () => clearTimeout(timer);
  }, [awaiting]);
  const onHeard = useCallback(
    (audio: Take) => {
      setAwaiting(true);
      void deliver('', { images: [], audio, id: newId() }).then((ok) => {
        if (!ok) setAwaiting(false);
      });
    },
    [deliver],
  );

  const act = async (work: Promise<unknown>) => {
    setNote('');
    try {
      await work;
      await Promise.all([pull(), onChanged()]);
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  };

  const renderRow = useCallback(
    ({ item: row }: { item: Row }) =>
      'steps' in row ? (
        <ToolGroup steps={row.steps} computer={computer} taskId="" />
      ) : (
        <ItemRow item={row.item} computer={computer} taskId="" onAnswer={(text) => void deliver(text, { images: [] })} />
      ),
    [computer, deliver],
  );

  return (
    <View style={[styles.fill, { paddingBottom: keyboard }]}>
      <FlatList showsVerticalScrollIndicator={false}
        ref={list}
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={renderRow}
        contentContainerStyle={styles.log}
        onContentSizeChange={toEnd}
        onScroll={onScroll}
        scrollEventThrottle={100}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          loaded ? (
            <View style={styles.center}>
              <Text style={[type.title, { color: palette.accent, textAlign: 'center' }]}>{bot.name}</Text>
              <Text style={[type.small, { color: palette.muted, textAlign: 'center' }]}>{bot.description || 'Say hello.'}</Text>
            </View>
          ) : undefined
        }
        ListFooterComponent={running && rows.length ? <Working elapsed={elapsed} /> : undefined}
        initialNumToRender={24}
      />
      {interrupt ? <InterruptCard key={interrupt.interruptId} request={interrupt} onReply={(reply) => act(respondBot(computer, bot.id, interrupt.interruptId, reply).then(() => setInterrupt(null)))} /> : null}
      {view.cards.map((card) => (
        <CardStrip key={card.id} card={card} bot={bot} computer={computer} act={act} onAnswer={(text) => void deliver(text, { images: [] })} />
      ))}
      {note ? <Text style={[type.meta, styles.note, { color: palette.proof }]}>{note}</Text> : null}
      {call ? <CallScreen name={bot.name} avatar={<Avatar bot={bot} size={64} />} busy={sending || awaiting || running} speaking={speaking} problem={note} computer={computer} onHeard={onHeard} onListen={() => warmVoice(computer)} onEnd={onEndCall} /> : null}
      <Composer
        host="bot"
        running={running}
        commands={[]}
        busy={sending}
        keyboardOpen={keyboard > 0}
        onSend={deliver}
        computer={computer}
        onListen={() => warmVoice(computer)}
        onStop={() => act(cancelBot(computer, bot.id))}
        approval={approval}
        onApproval={() => {
          Haptics.selectionAsync().catch(() => {});
          setApprovalOpen(true);
        }}
      />
      <ApprovalSheet
        open={approvalOpen}
        mode={approval}
        changing={savingApproval}
        error=""
        onChange={async (_mode, value) => {
          setSavingApproval(true);
          await act(setAutoApprove(computer, bot, value === 'auto'));
          setSavingApproval(false);
          setApprovalOpen(false);
        }}
        onClose={() => setApprovalOpen(false)}
      />
    </View>
  );
}

// Bumped to cut off whatever is being spoken (call ended, bot changed).
let saying = 0;
export const hush = () => {
  saying += 1;
  Speech.stop();
};

type Voice = { uri: string } | null;

/** One piece of a reply in the bot's NovaDesk voice, ready to play; null when it has none. */
async function voiceFor(computer: Computer, botId: string, text: string, slot: number): Promise<Voice> {
  const audio = await botSpeech(computer, botId, text).catch(() => null);
  if (!audio) return null;
  // Two files, taken in turn: the next piece is written while this one plays.
  const file = new File(Paths.cache, `bot-reply-${slot % 2}.${audio.mime === 'audio/mpeg' ? 'mp3' : audio.mime === 'audio/ogg' ? 'ogg' : 'wav'}`);
  await file.write(audio.data, { encoding: 'base64' });
  return { uri: file.uri };
}

async function play(voice: Voice, text: string): Promise<void> {
  if (!voice) {
    await new Promise<void>((done) => Speech.speak(text, { onDone: done, onStopped: done, onError: () => done() }));
    return;
  }
  await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
  const player = createAudioPlayer({ uri: voice.uri });
  await new Promise<void>((done) => {
    const sub = player.addListener('playbackStatusUpdate', (status) => {
      if (status.didJustFinish) {
        sub.remove();
        done();
      }
    });
    player.play();
  });
  player.remove();
}

/**
 * One reply aloud: the bot's NovaDesk voice when it has one, else the phone's. Spoken a
 * sentence or two at a time, the next made and fetched while the last plays, so the
 * first words start after one short piece, not after the whole reply has crossed the relay.
 */
async function say(computer: Computer, botId: string, text: string): Promise<void> {
  const mine = saying;
  const parts = pieces(text);
  let next = voiceFor(computer, botId, parts[0] ?? text, 0);
  for (let i = 0; i < parts.length && saying === mine; i += 1) {
    const ready = await next;
    if (i + 1 < parts.length) next = voiceFor(computer, botId, parts[i + 1], i + 1);
    if (saying !== mine) return;
    await play(ready, parts[i]);
  }
}

function CardStrip({ card, bot, computer, act, onAnswer }: { card: Card; bot: Bot; computer: Computer; act: (work: Promise<unknown>) => Promise<void>; onAnswer: (text: string) => void }) {
  const palette = usePalette();
  const [title, detail] = card.type === 'approval' ? [card.title, card.detail] : card.type === 'connect' ? [`Connect ${card.name}`, card.reason] : [`${bot.name} asks`, card.question];
  return (
    <View accessibilityRole="alert" style={[styles.card, { borderColor: palette.accent, backgroundColor: palette.panel }]}>
      <Chip label={title} strike />
      {detail ? (
        <ScrollView showsVerticalScrollIndicator={false} style={styles.cardText} nestedScrollEnabled>
          <Markdown text={detail} />
        </ScrollView>
      ) : null}
      <View style={styles.actions}>
        {card.type === 'approval' ? (
          <>
            <Small label="Allow once" onPress={() => act(answerCard(computer, card.id, 'allow'))} />
            <Small label="Always" onPress={() => act(answerCard(computer, card.id, 'always'))} />
            <Small label="Deny" danger onPress={() => act(answerCard(computer, card.id, 'deny'))} />
          </>
        ) : card.type === 'connect' ? (
          <>
            <Small label="Connect" onPress={() => act(connectApp(computer, card.toolkit).then((url) => Linking.openURL(url)))} />
            <Small label="Done" onPress={() => act(appConnected(computer, bot.id, card.id, card.name))} />
          </>
        ) : (
          card.options.map((option) => <Small key={option} label={option} onPress={() => onAnswer(option)} />)
        )}
      </View>
    </View>
  );
}

/** Nova's own live approval: a tool, a plan or a question. */
function InterruptCard({ request, onReply }: { request: Interrupt; onReply: (reply: InterruptReply) => Promise<void> }) {
  const palette = usePalette();
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const payload = request.payload && typeof request.payload === 'object' ? request.payload : {};
  const reply = async (value: InterruptReply) => {
    setBusy(true);
    await onReply(value);
    setBusy(false);
  };
  const question = request.kind === 'question';
  const plan = request.kind === 'plan';
  const options: string[] = question && Array.isArray(payload.options) ? payload.options.filter((o: unknown) => typeof o === 'string') : [];
  const body = question
    ? String(payload.question ?? payload.questions?.[0]?.question ?? 'Nova has a question')
    : plan && typeof payload.plan === 'string'
      ? payload.plan
      : '```json\n' + JSON.stringify(payload, null, 2) + '\n```';
  return (
    <View accessibilityRole="alert" style={[styles.card, { borderColor: palette.accent, backgroundColor: palette.panel }]}>
      <Chip label={question ? 'Question' : plan ? 'Review the plan' : 'Nova needs permission'} strike />
      <ScrollView showsVerticalScrollIndicator={false} style={styles.cardText} nestedScrollEnabled>
        <Markdown text={body} />
      </ScrollView>
      {question || plan ? (
        <TextInput
          value={answer}
          onChangeText={setAnswer}
          placeholder={plan ? 'Feedback (optional)' : 'Answer'}
          placeholderTextColor={palette.muted}
          style={[styles.input, { color: palette.ink, borderColor: palette.line }]}
        />
      ) : null}
      <View style={styles.actions}>
        {question ? (
          <>
            {options.map((option, index) => (
              <Small key={option} label={option} disabled={busy} onPress={() => reply({ kind: 'question', answer: option, selectedIndex: index })} />
            ))}
            <Small label="Reply" disabled={busy || !answer.trim()} onPress={() => reply({ kind: 'question', answer: answer.trim(), selectedIndex: null })} />
            <Small label="Skip" disabled={busy} onPress={() => reply({ kind: 'question', answer: '', selectedIndex: null })} />
          </>
        ) : (
          <>
            <Small label={plan ? 'Approve plan' : 'Allow'} disabled={busy} onPress={() => reply(plan ? { kind: 'plan', approve: true } : { kind: 'tool', approve: true })} />
            <Small
              label={plan ? 'Request changes' : 'Deny'}
              danger
              disabled={busy}
              onPress={() => reply(plan ? { kind: 'plan', approve: false, feedback: answer.trim() } : { kind: 'tool', approve: false })}
            />
          </>
        )}
      </View>
    </View>
  );
}

export function Small({ label, onPress, danger = false, disabled = false, on = false }: { label: string; onPress: () => void; danger?: boolean; disabled?: boolean; on?: boolean }) {
  const palette = usePalette();
  const color = disabled ? palette.muted : danger ? palette.proof : on ? palette.ground : palette.accent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected: on }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.small, { borderColor: disabled ? palette.line : danger ? palette.proof : palette.accent, backgroundColor: on ? palette.accent : 'transparent', opacity: pressed ? 0.7 : 1 }]}
    >
      <Text style={[type.chip, { color }]}>{label.toUpperCase()}</Text>
    </Pressable>
  );
}

function BotDrawer({
  open,
  roster,
  current,
  computer,
  needsYou,
  onClose,
  onSelect,
  onNew,
  onEdit,
  onChanged,
}: {
  open: boolean;
  roster: Roster | null;
  current: string | null;
  computer: Computer;
  needsYou: (id: string) => boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNew: (room: boolean) => void;
  onEdit: (bot: Bot) => void;
  onChanged: () => Promise<void>;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const panel = Math.min(360, width * 0.86);
  const [query, setQuery] = useState('');
  const [acting, setActing] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const q = query.trim().toLowerCase();
  const bots = (roster?.bots ?? []).filter((b) => !q || `${b.name} ${b.label} ${b.description}`.toLowerCase().includes(q));

  const act = async (work: Promise<unknown>) => {
    setNote('');
    try {
      await work;
      setActing(null);
      await onChanged();
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Sheet open={open} onClose={onClose} closeLabel="Close bots" edge="left" panel={panel} style={[styles.drawer, { width: panel, paddingTop: insets.top + 12, backgroundColor: palette.ground, borderColor: palette.line }]}>
      <>
        <DrawerHead onNavigate={onClose} />
        <View style={styles.titleRow}>
          <Text style={[type.title, styles.grow, { color: palette.ink }]}>Bots</Text>
          <Small label="+ Bot" onPress={() => onNew(false)} />
          <Small label="+ Group" onPress={() => onNew(true)} />
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search bots"
          placeholderTextColor={palette.muted}
          accessibilityLabel="Search bots"
          style={[styles.input, { color: palette.ink, borderColor: palette.line, backgroundColor: palette.panel }]}
        />
        {note ? <Text style={[type.meta, { color: palette.proof }]}>{note}</Text> : null}
        <KeyboardScroll contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
          {bots.map((b) => {
            const on = b.id === current;
            const working = roster?.running.includes(b.id);
            return (
              <View key={b.id}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityHint="Opens this bot's chat"
                  onPress={() => onSelect(b.id)}
                  onLongPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setActing(acting === b.id ? null : b.id);
                  }}
                  style={[styles.row, { borderColor: on ? palette.accent : 'transparent', backgroundColor: on ? palette.panel : 'transparent' }]}
                >
                  <Avatar bot={b} size={18} />
                  <View style={styles.grow}>
                    <Text numberOfLines={1} style={[type.small, { color: palette.ink }]}>
                      {b.name}
                      {b.primary ? ' ★' : ''}
                    </Text>
                    <Text numberOfLines={1} style={[type.meta, { color: palette.muted }]}>
                      {b.kind === 'room' ? `Group · ${b.members.length} members` : b.label || b.description || 'Bot'}
                    </Text>
                  </View>
                  {/* Chip pins itself to the top (alignSelf); the wrapper is what the row centres. */}
                  <View>{needsYou(b.id) ? <Chip label="needs you" tone="proof" /> : working ? <Chip label="working" tone="live" /> : null}</View>
                  <IconButton icon="more-vertical" label={`Actions for ${b.name}`} bordered={false} tone="muted" onPress={() => setActing(acting === b.id ? null : b.id)} />
                </Pressable>
                {acting === b.id ? (
                  <View style={[styles.actions, styles.rowActions, { borderColor: palette.line }]}>
                    <Small label="New chat" onPress={() => act(newBotChat(computer, b.id))} />
                    <Small label="Edit" onPress={() => onEdit(b)} />
                    {!b.primary ? <Small label="Delete" danger onPress={() => act(deleteBot(computer, b.id))} /> : null}
                  </View>
                ) : null}
              </View>
            );
          })}
          {!bots.length ? <Text style={[type.small, { color: palette.muted }]}>{q ? 'No bot matches.' : 'No bots yet.'}</Text> : null}
        </KeyboardScroll>
        <DrawerFoot onNavigate={onClose} />
      </>
    </Sheet>
  );
}

export const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', gap: 12, padding: 24 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: 1, zIndex: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  log: { padding: 14, gap: 10, flexGrow: 1 },
  note: { paddingHorizontal: 14, paddingBottom: 4 },
  card: { borderWidth: 1, borderRadius: radius.plate, marginHorizontal: 12, marginBottom: 8, padding: 14, gap: 8 },
  cardText: { maxHeight: 180 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rowActions: { borderWidth: 1, borderRadius: radius.plate, padding: 8, marginTop: 4 },
  small: { borderWidth: 1, borderRadius: radius.pill, minHeight: 40, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, minHeight: 44, paddingHorizontal: 16, borderRadius: radius.pill, fontFamily: fonts.mono, fontSize: 14 },
  drawer: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRightWidth: 1, borderTopRightRadius: radius.card, borderBottomRightRadius: radius.card, paddingHorizontal: 18, gap: 12 },
  list: { gap: 4, paddingBottom: 24 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingHorizontal: 12, borderWidth: 1, borderRadius: radius.field },
});
