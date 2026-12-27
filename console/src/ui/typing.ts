// Whether a key press happens while typing in a field: then the console's shortcuts are off, except
// Esc and Mod+Enter (contracts/console-ui.md "Keyboard map").
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable === true;
}
