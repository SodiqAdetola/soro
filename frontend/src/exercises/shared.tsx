// Shared pieces for exercise components (T060; FR-006, FR-011, FR-030, Principle X).
import type { ContentItem, Exercise } from '@soro/content-schema';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useT, type MessageKey } from '../i18n/index.ts';
import type { AnswerInput, GradeContext } from '../lesson/grade.ts';
import { Button } from '../ui/Button.tsx';
import { TargetText } from '../ui/TargetText.tsx';
import { Text } from '../ui/Text.tsx';
import { color, minTouchTarget, radius, space } from '../ui/tokens.ts';

export type ExerciseProps = {
  exercise: Exercise;
  ctx: GradeContext;
  /** The file URI of an image or audio item inside the installed pack. */
  mediaUri: (item: ContentItem) => string | undefined;
  /** True once answered: the inputs are locked while feedback shows. */
  disabled: boolean;
  onAnswer: (answer: AnswerInput) => void;
  /** An image or audio file failed to load; the runner skips the exercise (Assumptions). */
  onMediaFailure: () => void;
};

/** Text of an item in its own language: target text is never altered (FR-011), and each language
 * is announced as itself (FR-030). */
export function ItemText({
  ctx,
  itemId,
  variant,
}: {
  ctx: GradeContext;
  itemId: string;
  variant?: 'target' | 'body' | 'title';
}) {
  const item = ctx.items.get(itemId);
  const profile = item?.languageCode === ctx.target.languageCode ? ctx.target : ctx.base;
  return <TargetText text={item?.text ?? ''} profile={profile} variant={variant ?? 'target'} />;
}

export const profileOf = (ctx: GradeContext, itemId: string) =>
  ctx.items.get(itemId)?.languageCode === ctx.target.languageCode ? ctx.target : ctx.base;

export function ExerciseFrame({
  instructionKey,
  children,
  canCheck,
  disabled,
  onCheck,
}: {
  instructionKey: MessageKey;
  children: ReactNode;
  canCheck: boolean;
  disabled: boolean;
  onCheck: () => void;
}) {
  const t = useT();
  return (
    <View style={styles.frame}>
      <Text variant="title" accessibilityRole="header">
        {t(instructionKey)}
      </Text>
      {children}
      {!disabled && (
        <Button
          label={t('lesson.check')}
          disabled={!canCheck}
          onPress={onCheck}
          testID="exercise-check"
        />
      )}
    </View>
  );
}

/** Renders a prompt sentence with its "___" blank shown as a gap and announced as "blank". */
export function BlankSentence({ ctx, itemId }: { ctx: GradeContext; itemId: string }) {
  const t = useT();
  const item = ctx.items.get(itemId);
  const profile = profileOf(ctx, itemId);
  const text = item?.text ?? '';
  const [before, after] = text.includes('___') ? text.split('___', 2) : [text, undefined];
  return (
    <Text
      variant="target"
      accessibilityLanguage={profile.screenReaderLang}
      accessibilityLabel={after === undefined ? text : `${before}${t('exercises.blank')}${after}`}
      style={{ writingDirection: profile.direction }}
    >
      {before}
      {after !== undefined && <Text style={styles.blank}>{'\u2003\u2003\u2003'}</Text>}
      {after}
    </Text>
  );
}

export type Option = { key: string; label: string; languageTag: string; content?: ReactNode };

/** A single-choice list: each option is a radio with a 44 pt target, and the selected one is
 * shown with a border, a check icon and its state (not colour alone, FR-031). */
export function OptionList({
  options,
  selected,
  disabled,
  onSelect,
  testIDPrefix = 'option',
}: {
  options: Option[];
  selected: string | undefined;
  disabled: boolean;
  onSelect: (key: string) => void;
  testIDPrefix?: string;
}) {
  return (
    <View accessibilityRole="radiogroup" style={styles.options}>
      {options.map((o) => {
        const on = o.key === selected;
        return (
          <Pressable
            key={o.key}
            testID={`${testIDPrefix}-${o.key}`}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityLanguage={o.languageTag}
            accessibilityState={{ checked: on, disabled }}
            disabled={disabled}
            onPress={() => onSelect(o.key)}
            style={[styles.option, on && styles.optionOn]}
          >
            <Text accessibilityElementsHidden importantForAccessibility="no" variant="bodyStrong">
              {on ? '\u25C9' : '\u25CB'}
            </Text>
            {o.content ?? (
              <Text variant="target" accessibilityLanguage={o.languageTag}>
                {o.label}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { gap: space.lg },
  blank: { textDecorationLine: 'underline' },
  options: { gap: space.sm },
  option: {
    minHeight: minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.background,
  },
  optionOn: { borderWidth: 3, borderColor: color.primary, backgroundColor: color.surface },
});

/** Options for text items, each announced in its own language. */
export function itemOptions(ctx: GradeContext, itemIds: readonly string[]): Option[] {
  return itemIds.map((id) => ({
    key: id,
    label: ctx.items.get(id)?.text ?? '',
    languageTag: profileOf(ctx, id).screenReaderLang,
  }));
}
