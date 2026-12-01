import { StyleSheet, Text, View } from 'react-native';

import { mono, usePalette } from '../lib/theme';

/**
 * Minimal Markdown, as on the web page: fenced code, inline code, paragraphs.
 * Plain text nodes only; nothing from the host is ever interpreted as markup
 * or links that run anything.
 */
export function Markdown({ text }: { text?: string }) {
  const palette = usePalette();
  const parts = String(text ?? '').split(/```[^\n]*\n?/);
  return (
    <View>
      {parts.map((part, index) => {
        if (index % 2) {
          return (
            <View
              key={index}
              style={[styles.pre, { backgroundColor: palette.ground, borderColor: palette.line }]}
            >
              <Text selectable style={[styles.code, { color: palette.ink }]}>
                {part.replace(/\n$/, '')}
              </Text>
            </View>
          );
        }
        return part
          .split(/\n{2,}/)
          .filter((para) => para.trim())
          .map((para, i) => (
            <Text key={`${index}-${i}`} selectable style={[styles.para, { color: palette.ink }]}>
              {para.split(/(`[^`\n]+`)/).map((bit, j) =>
                j % 2 ? (
                  <Text key={j} style={[styles.inline, { backgroundColor: palette.ground }]}>
                    {bit.slice(1, -1)}
                  </Text>
                ) : (
                  bit
                ),
              )}
            </Text>
          ));
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  para: { fontFamily: mono, fontSize: 15, lineHeight: 23, marginVertical: 4 },
  inline: { fontFamily: mono, fontSize: 14 },
  pre: { borderWidth: 1, padding: 10, marginVertical: 6 },
  code: { fontFamily: mono, fontSize: 13, lineHeight: 19 },
});
