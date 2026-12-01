import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { memo, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import type { Message } from '../lib/api';
import { useStrike } from '../lib/motion';
import { fonts, type, usePalette } from '../lib/theme';
import { Chip } from './ui';
import { Markdown } from './Markdown';

/**
 * One transcript entry. A new one is struck onto the screen; one already there
 * is drawn still. Long-press copies a message's text.
 */
function BubbleView({ message, strike = false }: { message: Message; strike?: boolean }) {
  const palette = usePalette();
  const motion = useStrike(message.role === 'tool' ? 'chip' : 'row', 0, strike);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (message.role === 'tool') {
    const ok = message.ok;
    const mark = ok === false ? '✗' : ok ? '✓' : '…';
    const markColor = ok === false ? palette.proof : ok ? palette.live : palette.muted;
    const detail = [message.input, message.output].filter(Boolean).join('\n\n').slice(0, 6000);
    return (
      <Animated.View style={motion}>
        <Pressable
          onPress={() => detail && setOpen((value) => !value)}
          accessibilityRole="button"
          accessibilityLabel={`Tool ${message.label || 'call'}${ok === false ? ', failed' : ok ? ', done' : ''}`}
          accessibilityState={{ expanded: open }}
          style={[styles.tool, { borderColor: palette.line }]}
        >
          <Text style={[type.small, { color: palette.muted }]}>
            <Text style={{ color: markColor }}>{mark} </Text>
            {message.label || 'tool'}
          </Text>
          {open && detail ? (
            <Text selectable style={[styles.toolDetail, { color: palette.ink, backgroundColor: palette.screen }]}>
              {detail}
            </Text>
          ) : null}
        </Pressable>
      </Animated.View>
    );
  }

  const user = message.role === 'user';
  const notice = message.role === 'notice';
  const assistant = message.role === 'assistant';
  const who = user ? 'You' : assistant ? message.author || 'Nova' : message.role;
  const copy = async () => {
    if (!message.text) return;
    await Clipboard.setStringAsync(message.text);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <Animated.View style={[user ? styles.right : null, motion]}>
      <Pressable
        onLongPress={notice ? undefined : copy}
        delayLongPress={350}
        accessibilityHint={notice ? undefined : 'Long-press to copy'}
        style={[
          styles.msg,
          { borderColor: palette.line, backgroundColor: palette.panel },
          user && { borderColor: palette.accent, backgroundColor: 'transparent' },
          assistant && { borderLeftWidth: 2, borderLeftColor: palette.accent },
          notice && [styles.notice, { backgroundColor: 'transparent' }],
        ]}
      >
        {notice ? null : (
          <View style={styles.head}>
            <Text style={[type.chip, { color: assistant ? palette.accent : palette.muted }]}>{who.toUpperCase()}</Text>
            {copied ? <Chip label="Copied" tone="live" strike /> : null}
          </View>
        )}
        {notice ? (
          <Text style={[type.small, { color: palette.muted }]}>{message.text}</Text>
        ) : (
          <Markdown text={message.text} />
        )}
      </Pressable>
    </Animated.View>
  );
}

export const Bubble = memo(BubbleView);

const styles = StyleSheet.create({
  right: { alignSelf: 'flex-end', maxWidth: '88%' },
  msg: { borderWidth: 1, paddingVertical: 10, paddingHorizontal: 12, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  notice: { borderStyle: 'dashed' },
  tool: { borderBottomWidth: 1, paddingVertical: 8, minHeight: 40, justifyContent: 'center' },
  toolDetail: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 17, padding: 8, marginTop: 6 },
});
