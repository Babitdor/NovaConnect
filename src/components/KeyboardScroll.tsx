import { createContext, forwardRef, type ComponentRef, useCallback, useContext, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ScrollView, TextInput, View, type ScrollViewProps } from 'react-native';

import { coveredBy, revealDelta } from '../lib/keyboardReveal';
import { useKeyboardFrame } from '../lib/useKeyboard';

type Scroller = ComponentRef<typeof ScrollView>;

const Reveal = createContext<() => void>(() => {});

/** Scrolls the focused field clear of the keyboard; a no-op outside a KeyboardScroll. */
export const useReveal = () => useContext(Reveal);

/**
 * A ScrollView for forms. The keyboard never resizes the app, so this makes the
 * room itself (a spacer as tall as the part of it the keyboard covers, which is
 * nothing when a parent already lifted it) and scrolls the focused field clear of
 * the keyboard with a gap. `Input` asks it to look again when you move to another
 * field or a multi-line box grows.
 */
export const KeyboardScroll = forwardRef<Scroller, ScrollViewProps>(function KeyboardScroll(
  { children, onScroll, keyboardShouldPersistTaps = 'handled', keyboardDismissMode = 'on-drag', ...rest },
  forwarded,
) {
  const ref = useRef<Scroller>(null);
  useImperativeHandle(forwarded, () => ref.current as Scroller);
  const offset = useRef(0);
  const frame = useKeyboardFrame();
  const latest = useRef(frame);
  const [covered, setCovered] = useState(0);

  useEffect(() => {
    latest.current = frame;
    if (frame.height === 0) return;
    ref.current?.measureInWindow((_x, y, _w, h) => setCovered(coveredBy({ top: y, bottom: y + h }, frame.top)));
  }, [frame]);

  const reveal = useCallback(() => {
    const view = ref.current;
    const input = TextInput.State.currentlyFocusedInput();
    if (!view || !input) return;
    view.measureInWindow((_x, viewTop, _w, viewHeight) => {
      input.measureInWindow((_ix, top, _iw, height) => {
        const { height: keyboard, top: keyboardTop } = latest.current;
        const bottom = keyboard > 0 ? Math.min(viewTop + viewHeight, keyboardTop) : viewTop + viewHeight;
        const delta = revealDelta({ top, bottom: top + height }, { top: viewTop, bottom });
        if (delta) view.scrollTo({ y: Math.max(0, offset.current + delta), animated: true });
      });
    });
  }, []);

  // The spacer has to be laid out before the field can scroll above the keyboard.
  useEffect(() => {
    if (frame.height === 0) return;
    const timer = setTimeout(reveal, 60);
    return () => clearTimeout(timer);
  }, [covered, frame.height, reveal]);

  return (
    <Reveal.Provider value={reveal}>
      <ScrollView showsVerticalScrollIndicator={false}
        ref={ref}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        keyboardDismissMode={keyboardDismissMode}
        onScroll={(event) => {
          offset.current = event.nativeEvent.contentOffset.y;
          onScroll?.(event);
        }}
        {...rest}
      >
        {children}
        <View style={{ height: frame.height === 0 ? 0 : covered }} />
      </ScrollView>
    </Reveal.Provider>
  );
});
