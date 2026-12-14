import { forwardRef, useRef, type ComponentRef } from 'react';
import { TextInput, type TextInputProps } from 'react-native';

import { useReveal } from './KeyboardScroll';

/**
 * Every form field. Inside a KeyboardScroll it asks to be scrolled clear of the
 * keyboard when it gets focus (so moving from one field to the next is checked
 * again) and while a multi-line box grows, keeping its bottom edge in view.
 */
export const Input = forwardRef<ComponentRef<typeof TextInput>, TextInputProps>(function Input(
  { onFocus, onBlur, onContentSizeChange, ...rest },
  ref,
) {
  const reveal = useReveal();
  const focused = useRef(false);
  return (
    <TextInput
      ref={ref}
      {...rest}
      onFocus={(event) => {
        focused.current = true;
        onFocus?.(event);
        // The keyboard may still be opening; the scroll view looks again when it is up.
        setTimeout(reveal, 80);
      }}
      onBlur={(event) => {
        focused.current = false;
        onBlur?.(event);
      }}
      onContentSizeChange={(event) => {
        onContentSizeChange?.(event);
        if (focused.current) requestAnimationFrame(reveal);
      }}
    />
  );
});
