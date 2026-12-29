// Hover feedback names for GlobalStyles.tsx: React Native Web writes `dataSet` as `data-*`
// attributes, which the stylesheet styles on :hover.
export type HoverKind = 'primary' | 'secondary' | 'danger' | 'link' | 'quiet';

/** Props that give a control the hover shade for its kind. */
export const hover = (kind: HoverKind): object => ({ dataSet: { hover: kind } });

/** Props that mark a whole row as clickable, with its hover shade and pointer. */
export const clickableRow: object = { dataSet: { row: 'true' } };
