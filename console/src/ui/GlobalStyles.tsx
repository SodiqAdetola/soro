// The console's interaction states and motion (contracts/console-ui.md "Interaction"; added
// 2026-12-27), as one stylesheet built from the current theme's tokens:
// - a 2px focus ring in `focus` for keyboard users on every control;
// - a pointer cursor on everything clickable, `not-allowed` on what is disabled;
// - hover: a subtle change of colour, named per control with `data-hover` (hover.ts);
// - motion: short transitions on hover and progress (`motion.press`), dialogs that fade and rise
//   in (`motion.sheet`); all of it off under Reduce Motion.
// - natural page scrolling: Expo's web reset sets `body { overflow: hidden }`, which the browser
//   applies to the whole window, so the wheel, keyboard and scrollbar could not scroll the page.
// React Native Web has no hover or focus-visible styles of its own, so these live in CSS.
import { useTheme } from '@soro/frontend/theme';
import { createElement } from 'react';

/** `a` mixed with `b` at `pct` per cent: a hover shade from two tokens. */
const mix = (a: string, b: string, pct: number) => `color-mix(in srgb, ${b} ${pct}%, ${a})`;

export function GlobalStyles() {
  const t = useTheme();
  const c = t.color;
  const fast = `${t.motion.press}ms`;
  const sheet = `${t.motion.sheet}ms`;
  const css = `
html,body,#root{height:auto !important;min-height:100%}
body{overflow:visible !important}
#root{min-height:100vh}
:focus-visible{outline:2px solid ${c.focus} !important;outline-offset:2px}
a,[role="button"],[role="link"],[role="radio"],[role="checkbox"],[role="menuitem"],[role="menuitemradio"],[data-row]{cursor:pointer}
[aria-disabled="true"],[aria-disabled="true"] *{cursor:not-allowed}
[data-hover],[data-row]{transition:background-color ${fast} ease,box-shadow ${fast} ease,transform ${fast} ease,border-color ${fast} ease,opacity ${fast} ease}
[data-hover="primary"]:hover:not([aria-disabled="true"]){background-color:${mix(c.primary, c.text, 14)} !important}
[data-hover="secondary"]:hover:not([aria-disabled="true"]){background-color:${mix(c.surface, c.text, 6)} !important}
[data-hover="danger"]:hover:not([aria-disabled="true"]){background-color:${c.incorrectSubtle} !important}
[data-hover="link"]:hover:not([aria-disabled="true"]) *{text-decoration-line:underline}
[data-hover="quiet"]:hover:not([aria-disabled="true"]):not([aria-current="page"]):not([aria-current="true"]){background-color:${mix(c.surface, c.text, 6)} !important}
[data-row]:hover{background-color:${mix(c.surface, c.text, 4)}}
[data-meter]{transition:width ${sheet} ease}
[data-scrim]{animation:soro-fade ${sheet} ease}
[role="dialog"]{animation:soro-rise ${sheet} ease}
[data-toast]{animation:soro-rise ${fast} ease}
[data-skip]{position:absolute !important;left:8px;top:-200px !important;z-index:100}
[data-skip]:focus{top:8px !important}
@keyframes soro-fade{from{opacity:0}to{opacity:1}}
@keyframes soro-rise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion: reduce){*,*::before,*::after{transition:none !important;animation:none !important;scroll-behavior:auto !important}}
`;
  return createElement('style', { 'data-console-styles': '' }, css);
}
