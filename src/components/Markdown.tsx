import { Fragment } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { OpenUIBlock } from './OpenUIBlock';
import { usePref } from '../lib/prefs';
import { TEXT_SIZES } from '../lib/prefsShape';
import { fonts, type, usePalette, radius } from '../lib/theme';

/**
 * The Markdown Nova writes, read on a phone: headings (engraved serif), lists,
 * fenced code, inline code and bold. Everything is a plain text node; nothing
 * from the host is interpreted as markup or as a link that runs anything.
 */

type Block =
  | { kind: 'code'; text: string; lang: string; open?: boolean }
  | { kind: 'heading'; text: string; level: number }
  | { kind: 'item'; text: string; marker: string; depth: number }
  | { kind: 'para'; text: string };

export function parseBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  let para: string[] = [];
  const flush = () => {
    if (para.join('').trim()) blocks.push({ kind: 'para', text: para.join('\n').trim() });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s*(```|~~~)\s*([\w+-]*)/);
    if (fence) {
      flush();
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) body.push(lines[i]);
      // No closing fence yet: the block is still being written.
      blocks.push({ kind: 'code', text: body.join('\n'), lang: fence[2], ...(i >= lines.length && { open: true }) });
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flush();
      blocks.push({ kind: 'heading', text: heading[2].trim(), level: heading[1].length });
      continue;
    }
    const item = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (item) {
      flush();
      blocks.push({ kind: 'item', text: item[3], marker: item[2], depth: Math.min(Math.floor(item[1].length / 2), 3) });
      continue;
    }
    if (!line.trim()) flush();
    else para.push(line);
  }
  flush();
  return blocks;
}

/** A text style at the reader's chosen size. */
const sized = <T extends { fontSize: number; lineHeight: number }>(style: T, scale: number): T =>
  scale === 1 ? style : { ...style, fontSize: style.fontSize * scale, lineHeight: style.lineHeight * scale };

function Inline({ text, color, scale }: { text: string; color: string; scale: number }) {
  const palette = usePalette();
  return (
    <>
      {text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).map((bit, i) => {
        if (bit.startsWith('`') && bit.endsWith('`') && bit.length > 2) {
          return (
            <Text key={i} style={[styles.inline, { color, backgroundColor: palette.ground, fontSize: 14 * scale }]}>
              {bit.slice(1, -1)}
            </Text>
          );
        }
        if (bit.startsWith('**') && bit.endsWith('**') && bit.length > 4) {
          return (
            <Text key={i} style={{ fontFamily: fonts.monoBold }}>
              {bit.slice(2, -2)}
            </Text>
          );
        }
        return <Fragment key={i}>{bit}</Fragment>;
      })}
    </>
  );
}

export function Markdown({ text, color, id = '' }: { text?: string; color?: string; id?: string }) {
  const palette = usePalette();
  const ink = color ?? palette.ink;
  const scale = TEXT_SIZES[usePref('textSize')];
  const body = sized(type.body, scale);
  const code = sized(CODE, scale);
  return (
    <View style={styles.doc}>
      {parseBlocks(String(text ?? '')).map((block, i) => {
        switch (block.kind) {
          case 'code': {
            const source = (
              <View key={i} style={[styles.pre, { backgroundColor: palette.screen, borderColor: palette.line }]}>
                {block.lang ? (
                  <Text style={[type.chip, styles.lang, { color: palette.accent }]}>{block.lang.toUpperCase()}</Text>
                ) : null}
                {block.lang === 'diff' ? (
                  block.text.split('\n').map((line, n) => (
                    <Text
                      key={n}
                      selectable
                      style={[
                        code,
                        {
                          color: line.startsWith('+') ? palette.live : line.startsWith('-') ? palette.proof : line.startsWith('@@') ? palette.accent : palette.muted,
                        },
                      ]}
                    >
                      {line || ' '}
                    </Text>
                  ))
                ) : (
                  <Text selectable style={[code, { color: palette.ink }]}>
                    {block.text}
                  </Text>
                )}
              </View>
            );
            if (block.lang !== 'openui-lang') return source;
            return <OpenUIBlock key={i} id={`${id}:${i}`} source={block.text} streaming={!!block.open} fallback={source} markdown={(inner) => <Markdown text={inner} color={color} />} />;
          }
          case 'heading':
            return (
              <Text
                key={i}
                accessibilityRole="header"
                style={[
                  sized(block.level <= 2 ? type.title : H3, scale),
                  { color: block.level <= 2 ? palette.accent : ink },
                ]}
              >
                {block.text}
              </Text>
            );
          case 'item':
            return (
              <View key={i} style={[styles.item, { paddingLeft: block.depth * 14 }]}>
                <Text style={[body, { color: palette.accent }]}>
                  {/^\d/.test(block.marker) ? block.marker : '—'}
                </Text>
                <Text selectable style={[body, styles.flex, { color: ink }]}>
                  <Inline text={block.text} color={ink} scale={scale} />
                </Text>
              </View>
            );
          default:
            return (
              <Text key={i} selectable style={[body, { color: ink }]}>
                <Inline text={block.text} color={ink} scale={scale} />
              </Text>
            );
        }
      })}
    </View>
  );
}

const H3 = { fontFamily: fonts.monoBold, fontSize: 15, lineHeight: 22 };
const CODE = { fontFamily: fonts.mono, fontSize: 13, lineHeight: 19 };

const styles = StyleSheet.create({
  doc: { gap: 8 },
  inline: { fontFamily: fonts.mono },
  pre: { borderRadius: radius.field, overflow: 'hidden', borderWidth: 1, padding: 10, gap: 4 },
  lang: { opacity: 0.9 },
  item: { flexDirection: 'row', gap: 8 },
  // Not flex: 1. A zero basis lets a shrink-wrapped bubble measure the text narrower
  // than it lays out, so a long list spills past the bubble's border.
  flex: { flexShrink: 1 },
});
