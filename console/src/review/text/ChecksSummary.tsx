// The quality checks of an entry, once (2026-12-29): one line saying all passed, or how many need
// your eye, with each failure standing out beside the text it is about. The full list, each check
// once however many parts it ran on, opens on request. Integrity checks are never here: a failure of
// one is a system fault, not something to review.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Part } from '../../gateway/types.ts';
import { useConsoleT } from '../../i18n/index.ts';
import { Action, fonts } from '../../ui/controls.tsx';
import { Glyph } from '../../ui/icons.tsx';
import { PartRow, useCheckLabel } from './PartRow.tsx';

export function ChecksSummary({ parts }: { parts: Part[] }) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const label = useCheckLabel();
  const [listed, setListed] = useState(false);
  const [details, setDetails] = useState(false);
  // One text can stand in several places of an entry (a tile and a form): its checks count once.
  const seen = new Set<string>();
  const ran = parts
    .filter((p) => !seen.has(p.itemId) && seen.add(p.itemId))
    .flatMap((p) => (p.validation?.checks ?? []).map((c) => ({ ...c, part: p })));
  const failures = ran.filter((c) => c.verdict !== 'pass');
  const failedIds = new Set(failures.map((c) => c.checkId));
  const ids = [...new Set(ran.map((c) => c.checkId))];
  const unchecked = parts.some((p) => !p.validation);
  return (
    <View style={styles.box} testID="checks">
      <View style={styles.head}>
        {ids.length ? (
          <View style={styles.line} testID="checks-summary">
            <Glyph
              name={failures.length ? 'cross' : 'check'}
              size={18}
              color={failures.length ? 'incorrect' : 'correct'}
            />
            <Text style={styles.summary} color={failures.length ? 'incorrect' : 'text'}>
              {failures.length
                ? t('console.text.checksFailed', { count: failedIds.size })
                : t('console.text.checksPassed', { count: ids.length })}
            </Text>
          </View>
        ) : null}
        {ids.length ? (
          <Action
            size="m"
            variant="link"
            label={t(listed ? 'console.text.hideChecks' : 'console.text.showChecks')}
            expanded={listed}
            onPress={() => setListed((v) => !v)}
          />
        ) : null}
        <Action
          size="m"
          variant="link"
          label={t(details ? 'console.text.hideDetails' : 'console.text.showDetails')}
          expanded={details}
          onPress={() => setDetails((v) => !v)}
        />
      </View>
      {unchecked ? (
        <Text style={styles.text} color="textMuted">
          {t('console.text.noChecks')}
        </Text>
      ) : null}
      {failures.map((c) => (
        <Text key={`${c.part.itemId}.${c.checkId}`} style={styles.failure} color="incorrect">
          {t('console.text.checkOn', {
            check: t('console.text.checkResult', { label: label(c.checkId), verdict: c.verdict }),
            text: c.part.text,
          })}
        </Text>
      ))}
      {listed ? (
        <View role="list" style={styles.list}>
          {ids.map((id) => {
            const bad = failedIds.has(id);
            const verdict = bad ? failures.find((c) => c.checkId === id)!.verdict : 'pass';
            return (
              <View key={id} role="listitem" style={styles.line}>
                <Glyph
                  name={bad ? 'cross' : 'check'}
                  size={16}
                  color={bad ? 'incorrect' : 'correct'}
                />
                <Text style={styles.text} color={bad ? 'incorrect' : 'text'}>
                  {t('console.text.checkResult', { label: label(id), verdict })}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
      {details ? (
        <View style={styles.details} testID="part-details">
          {parts.map((p) => (
            <PartRow key={`${p.itemId}.${p.role}`} part={p} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    box: {
      gap: t.space[2],
      paddingVertical: t.space[3],
      paddingHorizontal: 18,
      borderRadius: t.radius.m,
      backgroundColor: t.color.surfaceSunken,
    },
    head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: t.space[4] },
    line: { flexDirection: 'row', alignItems: 'center', gap: t.space[2] },
    summary: { fontFamily: f.semibold, fontSize: 15, lineHeight: 20 },
    failure: { fontFamily: f.semibold, fontSize: 15, lineHeight: 24 },
    text: { fontFamily: f.regular, fontSize: 15, lineHeight: 20 },
    list: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 6, columnGap: t.space[4] },
    details: { gap: t.space[2], borderTopWidth: 1, borderTopColor: t.color.border },
  });
};
