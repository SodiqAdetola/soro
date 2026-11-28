// The feedback panel (T062; FR-015 to FR-018, FR-030, FR-031). It states the outcome, always
// shows the correct form, marks the affected words and characters with a shape and an icon (not
// colour alone), and gives each dimension its own heading with spoken-style descriptions such as
// "Missing high tone on the 2nd vowel of word 1".
import { tokenize, type LanguageProfile } from '@soro/engine';
import { Fragment, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useT, useTDynamic } from '../i18n/index.ts';
import { Button } from '../ui/Button.tsx';
import { StatusBadge } from '../ui/StatusBadge.tsx';
import { Text } from '../ui/Text.tsx';
import { color, space } from '../ui/tokens.ts';
import { clustersOf, describeAll } from './describe.ts';
import type { Graded } from './grade.ts';

/** A triangle, decorative: the descriptions carry the meaning. */
const MARK_ICON = '\u25B2';
const LINE_PREFIX = `${MARK_ICON} `;
const PAIR_SEPARATOR = ' \u2014 ';

/** The correct form with affected words underlined and an icon after each; affected characters
 * are also bold. Read by screen readers as the plain text, in the answer's language. */
function MarkedAnswer({ graded }: { graded: Graded }) {
  const { matched, profile } = graded;
  const words = new Set(graded.wordsWithDifferences);
  const chars = new Set(graded.differences.map((d) => `${d.position.token}:${d.position.char}`));
  const tokens = tokenize(matched, profile);
  const parts: ReactElement[] = [];
  let at = 0;
  for (const tok of tokens) {
    if (tok.start > at)
      parts.push(<Fragment key={`g${at}`}>{matched.slice(at, tok.start)}</Fragment>);
    if (!words.has(tok.index)) {
      parts.push(<Fragment key={`w${tok.index}`}>{tok.text}</Fragment>);
    } else {
      parts.push(
        <Text
          key={`w${tok.index}`}
          testID={`feedback-word-${tok.index}`}
          style={styles.affectedWord}
        >
          {clustersOf(tok.text).map((c, i) =>
            chars.has(`${tok.index}:${i}`) ? (
              <Text key={i} testID={`feedback-char-${tok.index}-${i}`} style={styles.affectedChar}>
                {c}
              </Text>
            ) : (
              <Fragment key={i}>{c}</Fragment>
            ),
          )}
          <Text style={styles.icon} accessibilityElementsHidden importantForAccessibility="no">
            {MARK_ICON}
          </Text>
        </Text>,
      );
    }
    at = tok.end;
  }
  if (at < matched.length) parts.push(<Fragment key="tail">{matched.slice(at)}</Fragment>);
  return (
    <Text
      variant="target"
      testID="feedback-correct-form"
      accessibilityLabel={matched}
      accessibilityLanguage={profile.screenReaderLang}
      style={{ writingDirection: profile.direction }}
    >
      {parts}
    </Text>
  );
}

function PairList({
  pairs,
  profile,
}: {
  pairs: NonNullable<Graded['pairs']>;
  profile: LanguageProfile;
}) {
  const t = useT();
  return (
    <View style={styles.group}>
      <Text variant="bodyStrong" accessibilityRole="header">
        {t('feedback.pairsHeading')}
      </Text>
      {pairs.map((p, i) => (
        <Text
          key={i}
          accessibilityLabel={t('feedback.pair', { prompt: p.prompt, answer: p.answer })}
        >
          {p.prompt}
          {PAIR_SEPARATOR}
          <Text variant="bodyStrong" accessibilityLanguage={profile.screenReaderLang}>
            {p.answer}
          </Text>
        </Text>
      ))}
    </View>
  );
}

export function Feedback({ graded, onContinue }: { graded: Graded; onContinue: () => void }) {
  const t = useT();
  const tKey = useTDynamic();
  const groups = describeAll(graded, graded.profile, t, tKey);
  const status = t(`ui.status.${graded.outcome}`);
  return (
    <View
      testID="feedback"
      accessibilityLiveRegion="polite"
      style={[
        styles.panel,
        graded.outcome === 'incorrect' ? styles.panelIncorrect : styles.panelOk,
      ]}
    >
      <View
        accessible
        accessibilityLabel={t('feedback.summary', { status, answer: graded.matched })}
      >
        <StatusBadge status={graded.outcome} />
      </View>
      {graded.pairs ? (
        <PairList pairs={graded.pairs} profile={graded.profile} />
      ) : (
        <View style={styles.group}>
          <Text variant="caption" color="textMuted">
            {t('feedback.correctForm')}
          </Text>
          <MarkedAnswer graded={graded} />
        </View>
      )}
      {groups.map((g) => (
        <View key={g.labelKey} style={styles.group} testID={`feedback-dimension-${g.labelKey}`}>
          <Text variant="bodyStrong" accessibilityRole="header">
            {g.label}
          </Text>
          {g.lines.map((line, i) => (
            <Text key={i}>
              <Text accessibilityElementsHidden importantForAccessibility="no">
                {LINE_PREFIX}
              </Text>
              {line}
            </Text>
          ))}
        </View>
      ))}
      <Button label={t('lesson.continue')} onPress={onContinue} testID="feedback-continue" />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: space.md, padding: space.lg, borderTopWidth: 2 },
  panelOk: { backgroundColor: color.successSurface, borderTopColor: color.success },
  panelIncorrect: { backgroundColor: color.dangerSurface, borderTopColor: color.danger },
  group: { gap: space.xs },
  affectedWord: { textDecorationLine: 'underline', textDecorationStyle: 'solid' },
  affectedChar: { fontWeight: '700', textDecorationLine: 'underline' },
  icon: { fontSize: 12 },
});
