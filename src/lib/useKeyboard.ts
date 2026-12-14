import { useEffect, useState } from 'react';
import { Dimensions, Keyboard, Platform } from 'react-native';

export type KeyboardFrame = {
  /** How much of the screen the keyboard covers; 0 when it is closed. */
  height: number;
  /** Where the keyboard starts, in screen coordinates. */
  top: number;
};

const CLOSED: KeyboardFrame = { height: 0, top: Dimensions.get('screen').height };

/**
 * The keyboard's frame. Neither platform resizes the app for it here (Android
 * draws edge to edge, iOS never resizes), so screens lift or scroll their own
 * content by this much. A browser resizes the page on its own, so on the web the
 * keyboard stays closed.
 */
export function useKeyboardFrame(): KeyboardFrame {
  const [frame, setFrame] = useState<KeyboardFrame>(CLOSED);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (event) =>
      setFrame({
        height: event.endCoordinates.height,
        top: event.endCoordinates.screenY || Dimensions.get('screen').height - event.endCoordinates.height,
      }),
    );
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () =>
      setFrame({ height: 0, top: Dimensions.get('screen').height }),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return frame;
}

/** How much of the screen the keyboard covers (0 when closed). */
export function useKeyboardHeight(): number {
  return useKeyboardFrame().height;
}
