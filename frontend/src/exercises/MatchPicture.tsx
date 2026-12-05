// Match a word to a picture (T060; FR-006). Each picture is a radio labelled with its caption,
// so the exercise works with a screen reader. If a picture fails to load, the runner skips the
// exercise without penalty (spec Assumptions).
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useStyles, type Theme } from '../ui/theme.tsx';
import { ExerciseFrame, ItemText, OptionList, profileOf, type ExerciseProps } from './shared.tsx';

export function MatchPicture({
  exercise,
  ctx,
  mediaUri,
  disabled,
  onAnswer,
  onMediaFailure,
}: ExerciseProps) {
  const styles = useStyles(makeStyles);
  const [selected, setSelected] = useState<string>();
  const options = exercise.optionItemIds.map((id) => {
    const item = ctx.items.get(id);
    const uri = item ? mediaUri(item) : undefined;
    return {
      key: id,
      label: item?.text ?? '',
      languageTag: profileOf(ctx, id).screenReaderLang,
      target: false,
      content: (
        <Image
          testID={`picture-${id}`}
          source={uri ? { uri } : undefined}
          style={styles.picture}
          contentFit="cover"
          accessible={false}
          accessibilityIgnoresInvertColors
          onError={onMediaFailure}
        />
      ),
    };
  });
  return (
    <ExerciseFrame
      instructionKey="exercises.matchPicture.instruction"
      canCheck={selected !== undefined}
      disabled={disabled}
      onCheck={() => selected && onAnswer({ kind: 'selected', optionItemId: selected })}
    >
      {exercise.promptItemIds.map((id) => (
        <ItemText key={id} ctx={ctx} itemId={id} />
      ))}
      <OptionList
        options={options}
        selected={selected}
        disabled={disabled}
        onSelect={setSelected}
      />
    </ExerciseFrame>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    picture: { width: 120, height: 120, borderRadius: t.radius.s },
  });
