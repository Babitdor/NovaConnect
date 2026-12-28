import { Renderer, createLibrary, useIsStreaming, type ComponentRenderProps } from '@openuidev/react-lang';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import * as Haptics from '../lib/haptics';
import { SendReply } from '../lib/sendReply';
import { formFields, formMessage, list, num, obj, str, type Field, type Values } from '../lib/openuiData';
import { buildLibrary, type WidgetName } from '../lib/openuiSchema';
import { fonts, radius, type, usePalette } from '../lib/theme';
import { Pressable } from './Press';
import { Button } from './ui';

type Draw = React.FC<ComponentRenderProps<Record<string, unknown>>>;
type Markdown = (text: string) => ReactNode;
const Writing = createContext<Markdown>((text) => <Text>{text}</Text>);
const Key = createContext('');

/// What was already sent, so a row the list recycles cannot send twice.
// ponytail: in memory only; an app restart re-arms the buttons.
const sentValues = new Map<string, string>();

function useSend(statementId: string | undefined, content: string) {
  const send = useContext(SendReply);
  const key = `${useContext(Key)}:${statementId ?? content}`;
  const [sent, setSent] = useState<string | null>(() => sentValues.get(key) ?? null);
  return {
    sent,
    can: !!send && sent === null,
    send: async (mark: string, text: string) => {
      if (!send || sentValues.has(key)) return;
      sentValues.set(key, mark);
      setSent(mark);
      Haptics.selectionAsync().catch(() => {});
      // Failed to send: give the button back.
      if ((await send(text)) === false) {
        sentValues.delete(key);
        setSent(null);
      }
    },
  };
}

function Card({ title, children }: { title?: unknown; children: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={[styles.card, { borderColor: palette.line, backgroundColor: palette.ground }]}>
      {str(title) ? <Text accessibilityRole="header" style={[styles.title, { color: palette.accent }]}>{str(title)}</Text> : null}
      {children}
    </View>
  );
}

function Body({ children, muted }: { children: ReactNode; muted?: boolean }) {
  const palette = usePalette();
  return <Text selectable style={[type.meta, { color: muted ? palette.muted : palette.ink }]}>{children}</Text>;
}

function Bar({ label, value, share }: { label: string; value: string; share: number }) {
  const palette = usePalette();
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.tight}>
      <View style={styles.spread}>
        <Body>{label}</Body>
        <Body muted>{value}</Body>
      </View>
      <View style={[styles.track, { backgroundColor: palette.line }]}>
        <View style={[styles.fill, { backgroundColor: palette.accent, width: `${Math.max(0, Math.min(1, share)) * 100}%` }]} />
      </View>
    </View>
  );
}

// ponytail: every chart type draws as bars (a pie shows shares). Lines and
// slices need react-native-svg, a native module Expo Go users would have to build.
const Chart: Draw = ({ props }) => {
  const labels = list(props.labels, 50).map((l) => str(l));
  const series = list(props.series, 8).map(obj);
  const data = series.map((s) => list(s.data, 50).map(num));
  const pie = props.type === 'pie' || props.type === 'donut';
  const top = pie ? (data[0] ?? []).reduce((sum, v) => sum + Math.abs(v), 0) : Math.max(0, ...data.flat().map(Math.abs));
  const unit = str(props.unit);
  return (
    <Card title={props.title}>
      {(pie ? data.slice(0, 1) : data).map((values, s) => (
        <View key={s} style={styles.group}>
          {series.length > 1 && !pie ? <Body muted>{str(series[s].name)}</Body> : null}
          {values.map((value, i) => (
            <Bar
              key={i}
              label={labels[i] ?? String(i + 1)}
              value={pie && top ? `${value}${unit && ` ${unit}`} · ${Math.round((Math.abs(value) / top) * 100)}%` : `${value}${unit && ` ${unit}`}`}
              share={top ? Math.abs(value) / top : 0}
            />
          ))}
        </View>
      ))}
    </Card>
  );
};

const Table: Draw = ({ props }) => {
  const palette = usePalette();
  const columns = list(props.columns, 12).map((c) => str(c));
  const rows = list(props.rows).map((row) => list(row, 12).map((cell) => str(cell)));
  // Fixed widths keep the columns in line; a wide table scrolls sideways.
  const widths = columns.map((head, c) => Math.min(220, Math.max(56, 9 * Math.max(head.length, ...rows.map((row) => (row[c] ?? '').length)) + 12)));
  return (
    <Card title={props.title}>
      <ScrollView horizontal nestedScrollEnabled>
        <View>
          {[columns, ...rows].map((row, r) => (
            <View key={r} style={[styles.row, { borderBottomColor: palette.line }]}>
              {columns.map((_, c) => (
                <Text key={c} selectable style={[type.meta, styles.cell, { width: widths[c], color: r ? palette.ink : palette.accent }]}>
                  {row[c] ?? ''}
                </Text>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </Card>
  );
};

const Cards: Draw = ({ props }) => (
  <Card title={props.title}>
    {list(props.items, 48).map(obj).map((c, k) => (
      <Card key={k} title={c.title}>
        {str(c.badge) ? <Body muted>{str(c.badge).toUpperCase()}</Body> : null}
        {list(c.stats, 12).map(obj).map((s, i) => (
          <View key={i} style={styles.spread}>
            <Body muted>{str(s.label)}</Body>
            <Body>{str(s.value)}</Body>
          </View>
        ))}
        {str(c.body) ? <Body>{str(c.body)}</Body> : null}
        {list(c.bullets, 24).map((b, i) => <Body key={i}>{`— ${str(b)}`}</Body>)}
      </Card>
    ))}
  </Card>
);

const Callout: Draw = ({ props }) => {
  const palette = usePalette();
  const tone = str(props.tone);
  const edge = tone === 'danger' || tone === 'warning' ? palette.proof : tone === 'success' ? palette.live : palette.accent;
  return (
    <View style={[styles.card, styles.callout, { borderColor: edge }]}>
      {str(props.title) ? <Text style={[styles.title, { color: edge }]}>{str(props.title)}</Text> : null}
      <Body>{str(props.body)}</Body>
    </View>
  );
};

const Timeline: Draw = ({ props }) => (
  <Card title={props.title}>
    {list(props.items, 100).map(obj).map((step, k) => (
      <View key={k} style={styles.tight}>
        <Body>{`${step.status === 'done' ? '✓' : step.status === 'active' ? '●' : '○'} ${str(step.title)}`}</Body>
        {str(step.time) ? <Body muted>{str(step.time)}</Body> : null}
        {str(step.body) ? <Body muted>{str(step.body)}</Body> : null}
      </View>
    ))}
  </Card>
);

const Progress: Draw = ({ props }) => (
  <Card title={props.title}>
    {list(props.items, 50).map(obj).map((item, k) => {
      const max = num(item.max) || 100;
      const value = num(item.value);
      return <Bar key={k} label={str(item.label)} value={max === 100 ? `${value}%` : `${value} / ${max}`} share={value / max} />;
    })}
  </Card>
);

function Option({ label, on, disabled, onPress }: { label: string; on: boolean; disabled: boolean; onPress: () => void }) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.option, { borderColor: on ? palette.accent : palette.line, opacity: disabled && !on ? 0.5 : 1 }]}
    >
      <Text style={[type.chip, { color: on ? palette.accent : palette.ink }]}>{label}</Text>
    </Pressable>
  );
}

const Choices: Draw = ({ props, statementId }) => {
  const streaming = useIsStreaming();
  const options = list(props.options, 12).map((o) => str(o));
  const { sent, can, send } = useSend(statementId, JSON.stringify(options));
  // Wait for the whole program: half a label must not be tappable.
  if (streaming) return null;
  return (
    <View style={styles.group}>
      {str(props.prompt) ? <Body>{str(props.prompt)}</Body> : null}
      <View style={styles.wrap}>
        {options.map((o, k) => <Option key={k} label={o} on={sent === String(k)} disabled={!can} onPress={() => send(String(k), o)} />)}
      </View>
    </View>
  );
};

function FormCard({ title, fields, submit, statementId }: { title: string; fields: Field[]; submit: string; statementId?: string }) {
  const palette = usePalette();
  const { sent, can, send } = useSend(statementId, JSON.stringify(fields));
  const [values, setValues] = useState<Values>(() => {
    if (sent) return JSON.parse(sent) as Values;
    return Object.fromEntries(fields.map((f) => [f.name, f.type === 'checkbox' ? false : f.type === 'select' || f.type === 'radio' ? f.options[0] : '']));
  });
  const set = (name: string, value: string | boolean) => setValues((current) => ({ ...current, [name]: value }));
  const locked = sent !== null;
  return (
    <Card title={title}>
      {fields.map((f) => (
        <View key={f.name} style={styles.tight}>
          <Body muted>{f.type === 'date' ? `${f.label} (YYYY-MM-DD)` : f.label}</Body>
          {f.type === 'checkbox' ? (
            <Switch accessibilityLabel={f.label} disabled={locked} value={values[f.name] === true} onValueChange={(v) => set(f.name, v)} />
          ) : f.type === 'select' || f.type === 'radio' ? (
            <View style={styles.wrap}>
              {f.options.map((o) => <Option key={o} label={o} on={values[f.name] === o} disabled={locked} onPress={() => set(f.name, o)} />)}
            </View>
          ) : (
            <TextInput
              accessibilityLabel={f.label}
              editable={!locked}
              multiline={f.type === 'textarea'}
              keyboardType={f.type === 'number' || f.type === 'slider' ? 'numeric' : 'default'}
              value={String(values[f.name] ?? '')}
              onChangeText={(v) => set(f.name, v)}
              style={[styles.input, { color: palette.ink, borderColor: palette.line }]}
            />
          )}
        </View>
      ))}
      <Button label={locked ? 'Sent' : submit} disabled={!can} onPress={() => send(JSON.stringify(values), formMessage(title, fields, values))} />
    </Card>
  );
}

const Form: Draw = ({ props, statementId }) => {
  // The fields' starting values are taken once, so wait for all of them.
  if (useIsStreaming()) return null;
  return <FormCard title={str(props.title)} fields={formFields(props.fields)} submit={str(props.submit) || 'Send'} statementId={statementId} />;
};

const widgets: Record<WidgetName, Draw> = { Chart, Table, Cards, Callout, Timeline, Progress, Form, Choices };

const library = buildLibrary(createLibrary, (name): Draw => {
  if (name === 'Text') return function TextBlock({ props }) { return <>{useContext(Writing)(str(props.markdown))}</>; };
  if (name === 'Section') return function Section({ props, renderNode }) { return <Card title={props.title}>{renderNode(props.children) as ReactNode}</Card>; };
  // A phone is one column wide, so "row" stacks too.
  if (name === 'Stack') return function Stack({ props, renderNode }) { return <View style={styles.stack}>{renderNode(props.children) as ReactNode}</View>; };
  return widgets[name];
});

/**
 * A ```openui-lang block: a layout written in OpenUI Lang. A program that draws
 * nothing, or that the parser rejects, shows as its source.
 */
export default function OpenUI({ source, streaming, id, markdown, fallback }: {
  source: string;
  streaming: boolean;
  id: string;
  markdown: Markdown;
  fallback: ReactNode;
}) {
  const [empty, setEmpty] = useState(false);
  const [error, setError] = useState(false);
  const failed = !streaming && (empty || error);
  return (
    <Writing value={markdown}>
      <Key value={id}>
        {failed ? fallback : (
          <Renderer
            response={source}
            library={library}
            isStreaming={streaming}
            publishObservability={false}
            onParseResult={(result) => setEmpty(!result?.root)}
            onError={(errors) => setError(errors.length > 0)}
          />
        )}
      </Key>
    </Writing>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 8 },
  group: { gap: 6 },
  tight: { gap: 3 },
  card: { borderWidth: 1, borderRadius: radius.field, padding: 10, gap: 8 },
  callout: { borderLeftWidth: 3, gap: 4 },
  title: { fontFamily: fonts.monoBold, fontSize: 15, lineHeight: 22 },
  spread: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8 },
  row: { flexDirection: 'row', borderBottomWidth: 1 },
  cell: { paddingVertical: 5, paddingRight: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: { borderWidth: 1, borderRadius: radius.field, minHeight: 40, paddingHorizontal: 14, justifyContent: 'center' },
  input: { fontFamily: fonts.mono, fontSize: 14, borderWidth: 1, borderRadius: radius.field, paddingHorizontal: 10, paddingVertical: 8 },
});
