/** A vertical span in window coordinates. */
export type Span = { top: number; bottom: number };

/** The gap kept between a field and the keyboard (or the top of the screen). */
export const REVEAL_GAP = 16;

/**
 * How far to scroll so `field` sits inside `visible` with a gap. Positive scrolls
 * the content up (to the field's bottom edge), negative scrolls back down to a
 * field that slid under the top. Zero when the field is already clear.
 *
 * The bottom edge wins when the field is taller than the room: that is where
 * the caret is in a multi-line box that grows as you type.
 */
export function revealDelta(field: Span, visible: Span, gap = REVEAL_GAP): number {
  if (field.bottom + gap > visible.bottom) return field.bottom + gap - visible.bottom;
  if (field.top - gap < visible.top) return field.top - gap - visible.top;
  return 0;
}

/** How much of a view is under the keyboard: the room its content needs at the end. */
export function coveredBy(view: Span, keyboardTop: number): number {
  return Math.max(0, view.bottom - keyboardTop);
}
