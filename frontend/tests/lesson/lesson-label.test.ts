// The report sheet's friendly lesson label (T280): never the lesson ID.
import { lessonLabel } from '../../src/lesson/lesson-label.ts';
import { fixtureOutline, readFixture } from '../helpers/packs.ts';
import { MESSAGES } from '../../src/i18n/messages.ts';
import { createIntl } from 'react-intl';

const outline = fixtureOutline(readFixture('yo-from-en-dev'));
const intl = createIntl({ locale: 'en', messages: MESSAGES.en });
const t = ((id: string, values?: Record<string, unknown>) =>
  intl.formatMessage({ id }, values as never)) as never;

it.each([
  ['l3', 'Unit 1 · Lesson 3'],
  ['l4', 'Unit 2 · Lesson 1'],
  ['r2', 'Unit 2 · Unit review'],
  ['l5', 'Unit 3 · Lesson 1'],
  ['sr1', 'Section review'],
  ['j1b', 'Jump-ahead test'],
])('%s is "%s"', (lessonId, label) => {
  expect(lessonLabel(outline, lessonId, t)).toBe(label);
});
