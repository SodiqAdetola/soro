// Renders a screen with a migrated in-memory database and the dev fixture course installed
// through installPack (verifyPack), signed by a per-test key the content env trusts.
import type { SpeechRoute } from '@soro/content-schema';
import { createLessonSession } from '@soro/engine';
import { render } from '@testing-library/react-native';
import type { ReactElement, ReactNode } from 'react';
import { View } from 'react-native';
import { DbProvider } from '../../src/db/context.tsx';
import { migrate, type Db } from '../../src/db/index.ts';
import { I18nProvider, type Locale } from '../../src/i18n/index.ts';
import { ContentProvider, type ContentEnv } from '../../src/packs/context.tsx';
import { installPack } from '../../src/packs/store.ts';
import type { ThemeId } from '../../src/ui/theme.tsx';
import { memoryDb } from './node-sqlite.ts';
import { TestShell } from './safe-area.tsx';
import { buildLessonPack, memoryStore, readFixture, testKey, type Fixture } from './packs.ts';

export const fixture = readFixture('yo-from-en-dev');

/** Saves an attempt at `lessonId` with every exercise before `exerciseId` answered correctly, so
 * the runner resumes at `exerciseId` (the fixture lessons open with their introductions). */
export async function resumeAt(db: Db, lessonId: string, exerciseId: string) {
  const lesson = fixture.lessons.find((l) => l.lessonId === lessonId)!;
  let s = createLessonSession(lesson, fixture.exercises);
  for (const id of lesson.exerciseIds.slice(0, lesson.exerciseIds.indexOf(exerciseId))) {
    s = s.submit(id, 'correct');
  }
  await db.runAsync(
    'INSERT INTO attempts (lesson_id, state) VALUES (?, ?)',
    lessonId,
    JSON.stringify({ session: s.serialize(), answers: [] }),
  );
  return s.progress();
}

export async function installedContent(
  lessons: string[] = ['l1', 'l2'],
  fx: Fixture = fixture,
  opts: { speech?: SpeechRoute; audio?: boolean } = {},
) {
  const db = memoryDb();
  await migrate(db);
  const store = memoryStore();
  const key = testKey();
  for (const l of lessons) {
    const r = await installPack(db, store, buildLessonPack(fx, l, key, opts), [key.trusted]);
    if (!r.ok) throw new Error(`fixture pack ${l} refused: ${JSON.stringify(r.error)}`);
  }
  const prepare = jest.fn(async () => {});
  const env: ContentEnv = { store, trustedKeys: [key.trusted], prepare };
  return { db, store, env, prepare };
}

export async function renderScreen(
  ui: ReactElement,
  {
    db,
    env,
    locale = 'en',
    scheme = 'light',
  }: { db: Db; env: ContentEnv; locale?: Locale; scheme?: ThemeId },
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestShell scheme={scheme}>
      <DbProvider db={db}>
        <ContentProvider env={env}>
          <I18nProvider locale={locale}>
            {locale === 'qps-rtl' ? (
              <View style={{ direction: 'rtl', flex: 1 }}>{children}</View>
            ) : (
              children
            )}
          </I18nProvider>
        </ContentProvider>
      </DbProvider>
    </TestShell>
  );
  return render(ui, { wrapper });
}
