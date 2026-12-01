import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Message } from '../lib/api';
import { mono, usePalette } from '../lib/theme';
import { Markdown } from './Markdown';

/** One transcript entry: a user or Nova message, a notice, or a folded tool call. */
export function Bubble({ message }: { message: Message }) {
  const palette = usePalette();
  const [open, setOpen] = useState(false);

  if (message.role === 'tool') {
    const mark = message.ok === false ? '✗' : message.ok ? '✓' : '…';
    const markColor = message.ok === false ? palette.proof : message.ok ? palette.live : palette.muted;
    const detail = [message.input, message.output].filter(Boolean).join('\n\n').slice(0, 6000);
    return (
      <Pressable
        onPress={() => setOpen((value) => !value)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={[styles.tool, { borderColor: palette.line }]}
      >
        <Text style={[styles.toolLabel, { color: palette.muted }]}>
          <Text style={{ color: markColor }}>{mark} </Text>
          {message.label || 'tool'}
        </Text>
        {open && detail ? (
          <Text selectable style={[styles.toolDetail, { color: palette.ink, backgroundColor: palette.panel }]}>
            {detail}
          </Text>
        ) : null}
      </Pressable>
    );
  }

  const user = message.role === 'user';
  const notice = message.role === 'notice';
  const who = user ? 'You' : message.role === 'assistant' ? message.author || 'Nova' : message.role;
  return (
    <View
      style={[
        styles.msg,
        { borderColor: palette.line, backgroundColor: palette.panel },
        user && [styles.user, { borderColor: palette.accent, backgroundColor: 'transparent' }],
        message.role === 'assistant' && { borderLeftWidth: 2, borderLeftColor: palette.accent },
        notice && [styles.notice, { backgroundColor: 'transparent' }],
      ]}
    >
      <Text style={[styles.who, { color: palette.muted }]}>{who.toUpperCase()}</Text>
      {notice ? (
        <Text style={[styles.noticeText, { color: palette.muted }]}>{message.text}</Text>
      ) : (
        <Markdown text={message.text} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  msg: { borderWidth: 1, paddingVertical: 10, paddingHorizontal: 12 },
  user: { alignSelf: 'flex-end', maxWidth: '88%' },
  notice: { borderStyle: 'dashed' },
  who: { fontFamily: mono, fontSize: 11, letterSpacing: 1, marginBottom: 4 },
  noticeText: { fontFamily: mono, fontSize: 13 },
  tool: { borderBottomWidth: 1, paddingVertical: 8, minHeight: 36 },
  toolLabel: { fontFamily: mono, fontSize: 13 },
  toolDetail: { fontFamily: mono, fontSize: 12, padding: 8, marginTop: 6 },
});
