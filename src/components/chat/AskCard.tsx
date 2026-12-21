import * as Haptics from '../../lib/haptics';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import type { Question } from '../../lib/api';
import { fonts, radius, type, usePalette } from '../../lib/theme';
import { Markdown } from '../Markdown';
import { Pressable } from '../Press';
import { Button, Chip } from '../ui';

export type AskAnswer = { selected?: number[]; text?: string; skip?: boolean };

/**
 * A question an agent is waiting on (NovaDesk's ask_user): its options as buttons,
 * a box for your own words when it takes them, and Skip.
 */
export function AskCard({ question, onAnswer }: { question: Question; onAnswer: (answer: AskAnswer) => Promise<void> }) {
  const palette = usePalette();
  const [picked, setPicked] = useState<number[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const free = question.freeText !== false || !question.options.length;

  const send = async (answer: AskAnswer) => {
    setBusy(true);
    try {
      await onAnswer(answer);
    } finally {
      setBusy(false);
    }
  };
  const choose = (index: number) => {
    Haptics.selectionAsync().catch(() => {});
    if (!question.multiple) void send({ selected: [index], text: text.trim() });
    else setPicked((old) => (old.includes(index) ? old.filter((i) => i !== index) : [...old, index]));
  };

  return (
    <View accessibilityRole="alert" style={[styles.card, { borderColor: palette.accent, backgroundColor: palette.panel }]}>
      <Chip label="Question" strike />
      <Markdown text={question.text} />
      {question.options.map((option, index) => {
        const on = picked.includes(index);
        return (
          <Pressable
            key={index}
            accessibilityRole={question.multiple ? 'checkbox' : 'button'}
            accessibilityState={question.multiple ? { checked: on } : undefined}
            accessibilityLabel={`Answer: ${option}`}
            disabled={busy}
            onPress={() => choose(index)}
            style={[styles.option, { borderColor: palette.accent, backgroundColor: on ? palette.accent : 'transparent' }]}
          >
            <Text style={[type.chip, { color: on ? palette.ground : palette.accent }]}>{index + 1}</Text>
            <Text style={[type.small, styles.grow, { color: on ? palette.ground : palette.ink }]}>{option}</Text>
          </Pressable>
        );
      })}
      {free ? (
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={question.options.length ? 'Or say something else' : 'Your answer'}
          placeholderTextColor={palette.muted}
          accessibilityLabel="Your answer"
          multiline
          style={[styles.field, { color: palette.ink, borderColor: palette.line }]}
        />
      ) : null}
      <View style={styles.actions}>
        <View style={styles.grow}>
          <Button label="Skip" kind="ghost" disabled={busy} onPress={() => send({ skip: true })} />
        </View>
        {question.multiple || free ? (
          <View style={styles.grow}>
            <Button label="Answer" busy={busy} disabled={busy || (!picked.length && !text.trim())} onPress={() => send({ selected: picked, text: text.trim() })} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.plate, borderWidth: 1, marginHorizontal: 12, marginBottom: 8, padding: 12, gap: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: radius.field, minHeight: 44, paddingHorizontal: 12, paddingVertical: 8 },
  field: { borderWidth: 1, borderRadius: radius.field, minHeight: 44, maxHeight: 120, paddingHorizontal: 12, paddingVertical: 8, fontFamily: fonts.mono, fontSize: 14 },
  actions: { flexDirection: 'row', gap: 8 },
  grow: { flex: 1 },
});
