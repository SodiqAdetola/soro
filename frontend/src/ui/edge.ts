// The tactile bottom edge of buttons, tiles, options and nodes (docs/design/README.md: "a solid
// 3–4px bottom edge rather than a blurred shadow; on press they move down by the edge height").
import type { ViewStyle } from 'react-native';

export const EDGE = 3;
export const NODE_EDGE = 4;

/** A solid edge under a control, or the pressed state: moved down by the edge, edge gone. */
export function edge(colour: string | undefined, pressed = false, height = EDGE): ViewStyle {
  if (!colour) return {};
  return pressed
    ? { transform: [{ translateY: height }], boxShadow: 'none' }
    : { boxShadow: `0 ${height}px 0 ${colour}` };
}
