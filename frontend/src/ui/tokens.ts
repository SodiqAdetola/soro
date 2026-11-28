// Design tokens (T042; constitution Principle X). Every screen and component takes its colour,
// type, spacing, radius and motion from here; one-off styling needs a justification in the plan.
// Plain data with no imports, so `soro a11y contrast` can check it outside the app.
//
// Layout uses logical properties (start/end, never left/right) so RTL works (Principle V).

export const color = {
  background: '#FFFFFF',
  surface: '#F5F3EF',
  text: '#1B1B1F',
  textMuted: '#55565C',
  border: '#76777D',
  primary: '#1D5AA6',
  onPrimary: '#FFFFFF',
  primaryPressed: '#164783',
  success: '#1B6E37',
  successSurface: '#E5F3EA',
  warning: '#7A5000',
  warningSurface: '#FFF3DC',
  danger: '#AE2A1F',
  dangerSurface: '#FCE9E7',
  focus: '#1D5AA6',
  disabledText: '#57585D',
  disabledSurface: '#E4E3E0',
} as const;

export type ColorToken = keyof typeof color;

/** Font sizes in points; components let them scale with the user's text size (dynamic type). */
export const type = {
  caption: { fontSize: 13, lineHeight: 18 },
  body: { fontSize: 17, lineHeight: 24 },
  bodyStrong: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
  target: { fontSize: 22, lineHeight: 30 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700' },
  display: { fontSize: 32, lineHeight: 40, fontWeight: '700' },
} as const;

export type TypeToken = keyof typeof type;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { sm: 6, md: 12, lg: 20, pill: 999 } as const;

/** Durations in ms. Components skip or shorten motion when the OS reduce-motion setting is on. */
export const motion = { fast: 150, normal: 250, slow: 400 } as const;

/** Minimum touch target, in points (WCAG 2.5.8 / Principle X: at least 44×44). */
export const minTouchTarget = 44;

export type ContrastUse = 'text' | 'largeText' | 'ui';

/** Every foreground/background pair the UI uses, checked in CI against WCAG 2.2 AA
 * (`pnpm a11y`): 4.5:1 for text, 3:1 for large text and for UI components and graphics. */
export const contrastPairs: readonly { fg: ColorToken; bg: ColorToken; use: ContrastUse }[] = [
  { fg: 'text', bg: 'background', use: 'text' },
  { fg: 'text', bg: 'surface', use: 'text' },
  { fg: 'textMuted', bg: 'background', use: 'text' },
  { fg: 'textMuted', bg: 'surface', use: 'text' },
  { fg: 'onPrimary', bg: 'primary', use: 'text' },
  { fg: 'onPrimary', bg: 'primaryPressed', use: 'text' },
  { fg: 'primary', bg: 'background', use: 'text' },
  { fg: 'success', bg: 'successSurface', use: 'text' },
  { fg: 'success', bg: 'background', use: 'text' },
  { fg: 'warning', bg: 'warningSurface', use: 'text' },
  { fg: 'danger', bg: 'dangerSurface', use: 'text' },
  { fg: 'danger', bg: 'background', use: 'text' },
  { fg: 'disabledText', bg: 'disabledSurface', use: 'text' },
  { fg: 'border', bg: 'background', use: 'ui' },
  { fg: 'border', bg: 'surface', use: 'ui' },
  { fg: 'focus', bg: 'background', use: 'ui' },
  { fg: 'primary', bg: 'surface', use: 'ui' },
  // Feedback panel (T062): text on the outcome surfaces, and their borders.
  { fg: 'text', bg: 'successSurface', use: 'text' },
  { fg: 'text', bg: 'dangerSurface', use: 'text' },
  { fg: 'textMuted', bg: 'successSurface', use: 'text' },
  { fg: 'textMuted', bg: 'dangerSurface', use: 'text' },
  { fg: 'success', bg: 'background', use: 'ui' },
  { fg: 'onPrimary', bg: 'success', use: 'largeText' }, // completion badge (T063)
  { fg: 'danger', bg: 'background', use: 'ui' },
];
