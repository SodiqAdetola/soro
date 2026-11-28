// Match pairs across the base and target languages (T060; FR-006). `promptItemIds[i]` pairs with
// `accepted[i]`; `optionItemIds` holds the target items, shuffled (content/fixtures/README.md).
// Choose a prompt, then the option that matches it. Each prompt announces its current match.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { Text } from '../ui/Text.tsx';
import { color, minTouchTarget, radius, space } from '../ui/tokens.ts';
import {
  ExerciseFrame,
  OptionList,
  itemOptions,
  profileOf,
  type ExerciseProps,
} from './shared.tsx';

export function MatchPairs({ exercise, ctx, disabled, onAnswer }: ExerciseProps) {
  const t = useT();
  const [active, setActive] = useState<string | undefined>(exercise.promptItemIds[0]);
  const [pairs, setPairs] = useState<Record<string, string>>({});
  const text = (id: string) => ctx.items.get(id)?.text ?? '';
  const complete = exercise.promptItemIds.every((p) => pairs[p]);

  const assign = (optionId: string) => {
    if (!active) return;
    const next = Object.fromEntries(Object.entries(pairs).filter(([, o]) => o !== optionId));
    next[active] = optionId;
    setPairs(next);
    setActive(exercise.promptItemIds.find((p) => !next[p]));
  };

  return (
    <ExerciseFrame
      instructionKey="exercises.matchPairs.instruction"
      canCheck={complete}
      disabled={disabled}
      onCheck={() =>
        onAnswer({
          kind: 'pairs',
          pairs: exercise.promptItemIds.map((p) => ({ promptItemId: p, optionItemId: pairs[p]! })),
        })
      }
    >
      <View style={styles.prompts}>
        {exercise.promptItemIds.map((p) => {
          const matched = pairs[p];
          const on = p === active;
          return (
            <Pressable
              key={p}
              testID={`pair-prompt-${p}`}
              accessibilityRole="button"
              accessibilityLabel={
                matched
                  ? t('exercises.matchPairs.pairA11y', { prompt: text(p), answer: text(matched) })
                  : `${text(p)}, ${t('exercises.matchPairs.unmatched')}`
              }
              accessibilityLanguage={profileOf(ctx, p).screenReaderLang}
              accessibilityState={{ selected: on, disabled }}
              disabled={disabled}
              onPress={() => setActive(p)}
              style={[styles.prompt, on && styles.promptOn]}
            >
              <Text variant="bodyStrong">{text(p)}</Text>
              <Text
                variant="target"
                accessibilityLanguage={
                  matched ? profileOf(ctx, matched).screenReaderLang : undefined
                }
                color={matched ? 'text' : 'textMuted'}
              >
                {matched ? text(matched) : '\u2014'}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <OptionList
        testIDPrefix="pair-option"
        options={itemOptions(ctx, exercise.optionItemIds)}
        selected={active ? pairs[active] : undefined}
        disabled={disabled || !active}
        onSelect={assign}
      />
    </ExerciseFrame>
  );
}

const styles = StyleSheet.create({
  prompts: { gap: space.sm },
  prompt: {
    minHeight: minTouchTarget,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.border,
  },
  promptOn: { borderWidth: 3, borderColor: color.primary },
});
