import { useState, type CSSProperties, type MouseEventHandler } from 'react';

interface HoverStyleResult {
  style: CSSProperties;
  onMouseEnter: MouseEventHandler;
  onMouseLeave: MouseEventHandler;
}

/** Merges `hoverStyle` over `baseStyle` while the element is hovered — the
 * inline-style equivalent of a `:hover` rule, for elements styled entirely
 * with per-instance style objects rather than a stylesheet. */
export function useHoverStyle(baseStyle: CSSProperties, hoverStyle: CSSProperties): HoverStyleResult {
  const [hovered, setHovered] = useState(false);
  return {
    style: hovered ? { ...baseStyle, ...hoverStyle } : baseStyle,
    onMouseEnter: () => {
      setHovered(true);
    },
    onMouseLeave: () => {
      setHovered(false);
    },
  };
}
