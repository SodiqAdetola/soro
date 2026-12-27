// The dashboard (spec 002 US3; T061 replaces this). Until then, the reviewer's courses on this
// computer, in their languages.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../src/auth/AuthProvider.tsx';
import type { Result } from '../src/gateway/bridge.ts';
import type { CourseSummary } from '../src/gateway/types.ts';
import { useConsoleT } from '../src/i18n/index.ts';
import { Empty, ErrorState, Loading } from '../src/ui/states.tsx';

export default function Dashboard() {
  const t = useConsoleT();
  const { review } = useAuth();
  const styles = useStyles(makeStyles);
  const [courses, setCourses] = useState<Result<CourseSummary[]>>();
  const load = () => void review.courses().then(setCourses);
  useEffect(load, [review]);
  return (
    <View style={styles.page}>
      <Text variant="title" role="heading">
        {t('console.title')}
      </Text>
      <Text variant="bodyStrong" role="heading" aria-level={2}>
        {t('console.courses.title')}
      </Text>
      {!courses ? (
        <Loading />
      ) : !courses.outcome.ok ? (
        <ErrorState errors={courses.outcome.errors} onRetry={load} />
      ) : !courses.outcome.data?.length ? (
        <Empty message={t('console.courses.empty')} />
      ) : (
        <View role="list">
          {courses.outcome.data.map((c) => (
            <View role="listitem" key={c.courseId}>
              <Text>{t('console.courses.item', { ...c })}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const makeStyles = (t: Theme) => StyleSheet.create({ page: { gap: t.space[3] } });
