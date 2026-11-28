// Build a sentence from a word bank, in either direction (T060; FR-006). Tiles are joined the
// way the answer language's profile segments words (engine joinWords), never assuming spaces.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { Text } from '../ui/Text.tsx';
import { color, minTouchTarget, radius, space } from '../ui/tokens.ts';
import { ExerciseFrame, ItemText, profileOf, type ExerciseProps } from './shared.tsx';

function Tile({
  word,
  label,
  languageTag,
  disabled,
  onPress,
  testID,
}: {
  word: string;
  label: string;
  languageTag: string;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityLanguage={languageTag}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.tile}
    >
      <Text variant="target" accessibilityLanguage={languageTag}>
        {word}
      </Text>
    </Pressable>
  );
}

export function WordBankBuild({ exercise, ctx, disabled, onAnswer }: ExerciseProps) {
  const t = useT();
  const tiles = exercise.optionItemIds.map((id) => ctx.items.get(id)?.text ?? '');
  const [chosen, setChosen] = useState<number[]>([]);
  const answerIn = profileOf(ctx, exercise.accepted[0]!.itemId);
  const lang = answerIn.screenReaderLang;
  const words = chosen.map((i) => tiles[i]!);
  return (
    <ExerciseFrame
      instructionKey="exercises.wordBankBuild.instruction"
      canCheck={chosen.length > 0}
      disabled={disabled}
      onCheck={() => onAnswer({ kind: 'tiles', value: words })}
    >
      {exercise.promptItemIds.map((id) => (
        <ItemText key={id} ctx={ctx} itemId={id} />
      ))}
      <View
        testID="wordbank-answer"
        accessible={chosen.length === 0}
        accessibilityLabel={chosen.length === 0 ? t('exercises.answerEmpty') : undefined}
        style={[styles.row, styles.answer, { direction: answerIn.direction }]}
      >
        {chosen.map((i, n) => (
          <Tile
            key={`${i}`}
            testID={`wordbank-chosen-${n}`}
            word={tiles[i]!}
            label={t('exercises.removeTile', { word: tiles[i]! })}
            languageTag={lang}
            disabled={disabled}
            onPress={() => setChosen(chosen.filter((x) => x !== i))}
          />
        ))}
      </View>
      <View style={[styles.row, { direction: answerIn.direction }]}>
        {tiles.map((word, i) =>
          chosen.includes(i) ? (
            <View
              key={i}
              style={[styles.tile, styles.used]}
              importantForAccessibility="no-hide-descendants"
            />
          ) : (
            <Tile
              key={i}
              testID={`wordbank-tile-${i}`}
              word={word}
              label={t('exercises.addTile', { word })}
              languageTag={lang}
              disabled={disabled}
              onPress={() => setChosen([...chosen, i])}
            />
          ),
        )}
      </View>
    </ExerciseFrame>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  answer: {
    minHeight: minTouchTarget + space.lg,
    padding: space.sm,
    borderBottomWidth: 2,
    borderColor: color.border,
  },
  tile: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: space.md,
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.background,
  },
  used: { backgroundColor: color.surface, borderStyle: 'dashed' },
});
