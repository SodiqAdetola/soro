// T044: asserts that every pressable element on screen has an accessibility role and a label
// (Principle X). A label is an explicit accessibilityLabel, or the text it contains.
/** The parts of RNTL 14's host-element API (`test-renderer` TestInstance) used here. */
export type HostNode = {
  type: string;
  props: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  children: (HostNode | string)[];
  queryAll(predicate: (n: HostNode) => boolean): HostNode[];
};

type Screen = { container: HostNode };

const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'switch',
  'checkbox',
  'radio',
  'tab',
  'menuitem',
  'togglebutton',
  'adjustable',
  'combobox',
  'search',
]);

function textContent(node: HostNode | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(textContent).join('');
}

export function pressables(screen: Screen): HostNode[] {
  return screen.container.queryAll(
    (n) =>
      // Host elements: Pressable/Touchable render a View with responder and click handlers;
      // Switch renders a host with onChange.
      typeof n.props.onClick === 'function' ||
      typeof n.props.onResponderRelease === 'function' ||
      typeof n.props.onPress === 'function' ||
      (typeof n.props.onChange === 'function' && n.props.accessibilityRole === 'switch') ||
      INTERACTIVE_ROLES.has(n.props.accessibilityRole ?? n.props.role),
  );
}

export function expectAccessible(screen: Screen): void {
  const problems: string[] = [];
  for (const node of pressables(screen)) {
    const role = node.props.accessibilityRole ?? node.props.role;
    const label =
      node.props.accessibilityLabel ?? node.props['aria-label'] ?? textContent(node).trim();
    const id = node.props.testID ? `#${node.props.testID}` : `<${String(node.type)}>`;
    if (!role) problems.push(`${id} has no accessibility role`);
    if (!label) problems.push(`${id} has no accessibility label`);
  }
  if (problems.length) throw new Error(`Inaccessible elements:\n  ${problems.join('\n  ')}`);
}
