import type { KeyboardEventHandler, MouseEventHandler } from 'react';

interface ClickableRowProps {
  role: 'button';
  tabIndex: number;
  onClick: MouseEventHandler;
  onKeyDown: KeyboardEventHandler;
}

/** Makes a non-interactive element (a styled `<div>` row/card) keyboard- and
 * screen-reader-accessible as a button, without changing its visual tag. */
export function clickableRow(onActivate: () => void): ClickableRowProps {
  return {
    role: 'button',
    tabIndex: 0,
    onClick: () => {
      onActivate();
    },
    onKeyDown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onActivate();
      }
    },
  };
}
