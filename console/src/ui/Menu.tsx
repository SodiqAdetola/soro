// A menu button (WAI-ARIA menu button pattern): the course switcher and each unit's "more
// actions". Opening moves focus to the first item; ↑/↓ move between items; Esc closes and returns
// focus to the button; leaving the menu or choosing an item closes it.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { Link } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { card, fonts, TooltipBubble, useTooltip } from './controls.tsx';
import { hover } from './hover.ts';

export type MenuItem = {
  key: string;
  label: string;
  /** The accessible name, when it says more than the label. */
  accessibilityLabel?: string;
  href?: string;
  onPress?: () => void;
  checked?: boolean;
};

export function Menu({
  label,
  trigger,
  items,
  open: controlled,
  onOpenChange,
  alignEnd = true,
  triggerStyle,
  tooltip = false,
  testID,
}: {
  /** The button's accessible name. */
  label: string;
  trigger: ReactNode;
  items: MenuItem[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Line the menu up with the button's end edge (else its start edge). */
  alignEnd?: boolean;
  /** An icon-only trigger: its name is shown on hover and focus. */
  tooltip?: boolean;
  triggerStyle?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const styles = useStyles(makeStyles);
  const tip = useTooltip();
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const setOpen = (o: boolean) => {
    setOwn(o);
    onOpenChange?.(o);
  };
  const box = useRef<HTMLElement | null>(null);
  const button = useRef<HTMLElement | null>(null);

  const entries = () => [
    ...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemradio"]') ??
      []),
  ];
  useEffect(() => {
    if (!open) return;
    entries()[0]?.focus();
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const onKeyDown = (e: { key: string; preventDefault(): void; stopPropagation(): void }) => {
    if (!open) return;
    const list = entries();
    const at = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      list[(at + step + list.length) % list.length]?.focus();
    }
  };

  return (
    <View
      ref={box as never}
      style={[styles.wrap, open && styles.raised]}
      testID={testID}
      {...({
        onKeyDown,
        onBlur: (e: FocusEvent) => {
          if (open && !box.current?.contains(e.relatedTarget as Node)) setOpen(false);
        },
      } as object)}
    >
      <Pressable
        ref={button as never}
        role="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onPress={() => setOpen(!open)}
        {...(tooltip ? tip.handlers : {})}
        {...hover('quiet')}
        style={triggerStyle}
      >
        {trigger}
      </Pressable>
      {tooltip && tip.shown && !open ? <TooltipBubble text={label} /> : null}
      {open ? (
        <View
          role="menu"
          aria-label={label}
          style={[styles.menu, alignEnd ? styles.end : styles.start]}
        >
          {items.map((it) => {
            const role = it.checked === undefined ? 'menuitem' : 'menuitemradio';
            const text = (
              <Text style={[styles.itemText, it.checked && styles.itemChecked]}>{it.label}</Text>
            );
            return it.href ? (
              <Link
                key={it.key}
                href={it.href as never}
                role={role as never}
                aria-label={it.accessibilityLabel ?? it.label}
                aria-checked={it.checked}
                onPress={() => setOpen(false)}
                style={styles.item as never}
                {...hover('quiet')}
              >
                {text}
              </Link>
            ) : (
              <Pressable
                key={it.key}
                role={role as never}
                aria-label={it.accessibilityLabel ?? it.label}
                aria-checked={it.checked}
                onPress={() => {
                  setOpen(false);
                  it.onPress?.();
                  button.current?.focus();
                }}
                style={styles.item}
                {...hover('quiet')}
              >
                {text}
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    wrap: { position: 'relative' },
    raised: { zIndex: 20 },
    menu: {
      ...card(t),
      position: 'absolute',
      top: '100%',
      marginTop: t.space[1],
      minWidth: 240,
      paddingVertical: 6,
      paddingHorizontal: 6,
      gap: 2,
      zIndex: 20,
    },
    end: { end: 0 },
    start: { start: 0 },
    item: {
      display: 'flex',
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: t.space[3],
      borderRadius: 10,
      textDecorationLine: 'none',
    } as ViewStyle,
    itemText: { fontFamily: f.medium, fontSize: 15, lineHeight: 20 },
    itemChecked: { fontFamily: f.semibold },
  });
};
