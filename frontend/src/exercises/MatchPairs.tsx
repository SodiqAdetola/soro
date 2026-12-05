// Match pairs across the base and target languages (T060; FR-006). `promptItemIds[i]` pairs with
// `accepted[i]`; `optionItemIds` holds the target items, shuffled (content/fixtures/README.md).
// Choose a prompt, then the option that matches it. Each prompt announces its current match.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { edge } from '../ui/edge.ts';
import { Text } from '../ui/Text.tsx';
import { useStyles, useTheme, type Theme } from '../ui/theme.tsx';
import {
  ExerciseFrame,
  OptionList,
  itemOptions,
  profileOf,
  type ExerciseProps,
} from './shared.tsx';

export function MatchPairs({ exercise, ctx, disabled, onAnswer }: ExerciseProps) {
  const t = useT();
  const { color: c } = useTheme();
  const styles = useStyles(makeStyles);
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
              style={({ pressed }) => [
                styles.prompt,
                on
                  ? { backgroundColor: c.primarySubtle, borderColor: c.primary }
                  : { backgroundColor: c.surface, borderColor: c.borderStrong },
                edge(on ? c.primary : c.tileEdge, pressed),
              ]}
            >
              <Text variant="bodyStrong" color={on ? 'onPrimarySubtle' : 'text'}>
                {text(p)}
              </Text>
              <Text
                variant="targetTile"
                accessibilityLanguage={
                  matched ? profileOf(ctx, matched).screenReaderLang : undefined
                }
                color={on ? 'onPrimarySubtle' : matched ? 'text' : 'textMuted'}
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

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    prompts: { gap: t.space[3] },
    prompt: {
      minHeight: t.size.touch,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: t.space[3],
      paddingHorizontal: t.space[4],
      paddingVertical: t.space[2],
      borderRadius: t.radius.m,
      borderWidth: 2,
    },
  });
