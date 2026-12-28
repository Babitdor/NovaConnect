import * as Haptics from '../../lib/haptics';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { Question } from '../../lib/api';
import { fonts, radius, type, usePalette } from '../../lib/theme';
import { Icon } from '../Icon';
import { Markdown } from '../Markdown';
import { Pressable } from '../Press';
import { easeNextLayout, useReducedMotion } from '../../lib/motion';
import { Grow, Pop, Strike } from '../ui';

export type AskAnswer = { selected?: number[]; text?: string; skip?: boolean };

/**
 * The questions an agent is waiting on (NovaDesk's ask_user), one at a time with
 * a pager when there are several. X folds the card to a bar, to read the chat.
 */
export function AskCards({ questions, onAnswer }: { questions: Question[]; onAnswer: (question: Question, answer: AskAnswer) => Promise<void> }) {
  const palette = usePalette();
  const [index, setIndex] = useState(0);
  // Folded for the questions waiting when X was tapped: a new one opens the card again.
  const [foldedFor, setFoldedFor] = useState('');
  const waiting = questions.map((q) => q.id).join(' ');
  const folded = !!foldedFor && foldedFor === waiting;
  const reduced = useReducedMotion();
  // Folding and opening ease between the card and the bar.
  const setFolded = (fold: boolean) => {
    easeNextLayout(reduced);
    setFoldedFor(fold ? waiting : '');
  };
  const count = questions.length;
  const at = Math.min(index, count - 1);
  if (!count) return null;
  const question = questions[at];

  if (folded) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${count === 1 ? 'A question is' : `${count} questions are`} waiting. Open`}
        onPress={() => setFolded(false)}
        style={[styles.bar, { borderColor: palette.accent, backgroundColor: palette.panel }]}
      >
        <Icon name="help-circle" size={18} color={palette.accent} />
        <Text numberOfLines={1} style={[type.small, styles.grow, { color: palette.ink }]}>
          {count === 1 ? 'A question is waiting' : `${count} questions are waiting`}
        </Text>
        <Icon name="chevron-up" size={18} color={palette.accent} />
      </Pressable>
    );
  }

  const step = (by: number) => {
    Haptics.selectionAsync().catch(() => {});
    setIndex(Math.max(0, Math.min(count - 1, at + by)));
  };
  return (
    <Strike accessibilityRole="alert" style={[styles.card, { borderColor: palette.line, backgroundColor: palette.panel }]}>
      <View style={styles.head}>
        {count > 1 ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous question" disabled={at === 0} onPress={() => step(-1)} style={styles.headButton}>
              <Icon name="chevron-left" size={20} color={at === 0 ? palette.muted : palette.ink} />
            </Pressable>
            <Text style={[type.small, { color: palette.muted }]}>
              {at + 1} of {count}
            </Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Next question" disabled={at === count - 1} onPress={() => step(1)} style={styles.headButton}>
              <Icon name="chevron-right" size={20} color={at === count - 1 ? palette.muted : palette.ink} />
            </Pressable>
          </>
        ) : (
          <Text style={[type.chip, styles.headLabel, { color: palette.accent }]}>QUESTION</Text>
        )}
        <View style={styles.grow} />
        <Pressable accessibilityRole="button" accessibilityLabel="Hide the question for now" onPress={() => setFolded(true)} style={styles.headButton}>
          <Icon name="x" size={20} color={palette.ink} />
        </Pressable>
      </View>
      {/* Keyed, so a choice or a draft never carries over to the next question. */}
      <AskCard key={question.id} question={question} onAnswer={(answer) => onAnswer(question, answer)} />
    </Strike>
  );
}

function AskCard({ question, onAnswer }: { question: Question; onAnswer: (answer: AskAnswer) => Promise<void> }) {
  const palette = usePalette();
  const [picked, setPicked] = useState<number[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const free = question.freeText !== false || !question.options.length;
  const ready = picked.length > 0 || text.trim().length > 0;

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
    if (question.multiple) {
      setPicked((old) => (old.includes(index) ? old.filter((i) => i !== index) : [...old, index]));
      return;
    }
    setPicked([index]); // the check shows while the answer is on its way
    void send({ selected: [index], text: text.trim() });
  };

  return (
    <>
      <ScrollView style={styles.question} nestedScrollEnabled showsVerticalScrollIndicator={false}>
        <Markdown text={question.text} />
      </ScrollView>
      <View>
        {question.options.map((option, index) => {
          const on = picked.includes(index);
          return (
            <Pressable
              key={index}
              accessibilityRole={question.multiple ? 'checkbox' : 'button'}
              accessibilityState={question.multiple ? { checked: on, disabled: busy } : { selected: on, disabled: busy }}
              accessibilityLabel={option}
              disabled={busy}
              onPress={() => choose(index)}
              style={[styles.option, index ? { borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.line } : null]}
            >
              <Pop on={on} style={[styles.number, { backgroundColor: on ? palette.accent : palette.raised }]}>
                <Text style={[type.small, { color: on ? palette.ground : palette.ink }]}>{index + 1}</Text>
              </Pop>
              <Text style={[type.body, styles.grow, { color: palette.ink }]}>{option}</Text>
              {on ? (
                <Grow>
                  <Icon name="check" size={22} color={palette.accent} />
                </Grow>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      <View style={[styles.footer, question.options.length ? { borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.line } : null]}>
        {free ? (
          <>
            <View style={[styles.number, { backgroundColor: palette.raised }]}>
              <Icon name="edit-2" size={16} color={palette.muted} />
            </View>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={question.options.length ? 'Something else' : 'Your answer'}
              placeholderTextColor={palette.muted}
              accessibilityLabel="Your answer"
              multiline
              editable={!busy}
              style={[styles.field, { color: palette.ink }]}
            />
          </>
        ) : (
          <View style={styles.grow} />
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={ready ? 'Send the answer' : 'Skip this question'}
          accessibilityState={{ disabled: busy, busy }}
          disabled={busy}
          onPress={() => send(ready ? { selected: picked, text: text.trim() } : { skip: true })}
          style={[styles.pill, { backgroundColor: ready ? palette.accent : palette.raised }]}
        >
          <Text style={[type.small, styles.pillText, { color: ready ? palette.ground : palette.ink }]}>{ready ? 'Send' : 'Skip'}</Text>
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: 1, marginHorizontal: 12, marginBottom: 8, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10, gap: 8 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.pill, borderWidth: 1, marginHorizontal: 12, marginBottom: 8, minHeight: 48, paddingHorizontal: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  headButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  headLabel: { paddingLeft: 4 },
  question: { maxHeight: 200 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, paddingVertical: 10 },
  number: { width: 32, height: 32, borderRadius: radius.chip, alignItems: 'center', justifyContent: 'center' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 10 },
  field: { flex: 1, minHeight: 44, maxHeight: 120, paddingVertical: 10, fontFamily: fonts.mono, fontSize: 15 },
  pill: { minHeight: 44, minWidth: 72, paddingHorizontal: 18, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontFamily: fonts.monoMedium },
  grow: { flexShrink: 1, flexGrow: 1 },
});
