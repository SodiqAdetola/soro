// Build a sentence from a word bank, in either direction (T060, T222; FR-006; screens.md 2).
// Tiles are joined the way the answer language's profile segments words (engine joinWords),
// never assuming spaces. Placed tiles sit on the answer line, the most recent one selected; used
// tiles leave a same-size ghost in the bank.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { useStyles, type Theme } from '../ui/theme.tsx';
import { WordTile, WordTileGhost } from '../ui/WordTile.tsx';
import { ExerciseFrame, ItemText, profileOf, type ExerciseProps } from './shared.tsx';

export function WordBankBuild({ exercise, ctx, disabled, onAnswer }: ExerciseProps) {
  const t = useT();
  const styles = useStyles(makeStyles);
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
        <ItemText key={id} ctx={ctx} itemId={id} target="targetL" />
      ))}
      <View
        testID="wordbank-answer"
        accessible={chosen.length === 0}
        accessibilityLabel={chosen.length === 0 ? t('exercises.answerEmpty') : undefined}
        style={[styles.row, styles.answer, { direction: answerIn.direction }]}
      >
        {chosen.map((i, n) => (
          <WordTile
            key={`${i}`}
            testID={`wordbank-chosen-${n}`}
            word={tiles[i]!}
            label={t('exercises.removeTile', { word: tiles[i]! })}
            languageTag={lang}
            selected={n === chosen.length - 1}
            disabled={disabled}
            onPress={() => setChosen(chosen.filter((x) => x !== i))}
          />
        ))}
      </View>
      <View style={[styles.row, styles.bank, { direction: answerIn.direction }]}>
        {tiles.map((word, i) =>
          chosen.includes(i) ? (
            <WordTileGhost key={i} word={word} />
          ) : (
            <WordTile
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

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] },
    // bundle.css `.so-answer-line`: a ruled line the placed tiles sit on.
    answer: {
      minHeight: 64,
      alignItems: 'flex-end',
      paddingBottom: t.space[2],
      borderBottomWidth: 2,
      borderBottomColor: t.color.border,
    },
    bank: { justifyContent: 'center' },
  });
