import Feather from '@expo/vector-icons/Feather';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps } from 'react';

/**
 * Line icons (Feather): one stroke weight that sits with the hairline rules.
 * Every icon button names itself for screen readers; the glyph alone never does.
 */
// ponytail: Feather has no hand, so that one glyph comes from Material Community Icons.
export type IconName = ComponentProps<typeof Feather>['name'] | 'hand';

export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color: string }) {
  if (name === 'hand') {
    return <MaterialCommunityIcons name="hand-back-right-outline" size={size} color={color} accessibilityElementsHidden importantForAccessibility="no" />;
  }
  return <Feather name={name} size={size} color={color} accessibilityElementsHidden importantForAccessibility="no" />;
}

/** Registered with the other fonts, so no icon pops in late. */
export const iconFonts = { ...Feather.font, ...MaterialCommunityIcons.font };
