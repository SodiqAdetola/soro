// T059, T205: the course screen. Sections in order with their level, units with their can-do goal
// and Tips; only the first lesson unlocked for a new learner; completing a lesson unlocks the
// next, across sections; completed lessons can be replayed (FR-005, FR-069, FR-074).
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { CourseScreen } from '../../app/(tabs)/course.tsx';
import { recordCompletion } from '../../src/sync/local-progress.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { pseudo } from '../helpers/render-rtl.tsx';
import { fixtureOutline } from '../helpers/packs.ts';
import { fixture, installedContent, renderScreen } from '../helpers/screen.tsx';
import { players } from '../helpers/expo-audio.ts';

const mockRouter = { push: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof import('react');
  return {
    useRouter: () => mockRouter,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});

beforeEach(() => jest.clearAllMocks());

const outline = fixtureOutline(fixture);
const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;

describe('CourseScreen', () => {
  it('runs content preparation (the dev seed) before reading packs', async () => {
    const c = await installedContent();
    await renderScreen(<CourseScreen />, c);
    await screen.findByTestId('lesson-l1');
    expect(c.prepare).toHaveBeenCalledWith(c.db, c.store);
  });

  it('a new learner sees units in order with only the first lesson unlocked', async () => {
    const c = await installedContent();
    await renderScreen(<CourseScreen />, c);
    expect(await screen.findByRole('header', { name: 'Unit 1' })).toBeTruthy();
    const l1 = screen.getByTestId('lesson-l1');
    const l2 = screen.getByTestId('lesson-l2');
    expect(l1.props.accessibilityLabel).toBe('Lesson 1, Unlocked');
    expect(l1.props.accessibilityState.disabled).toBe(false);
    expect(l2.props.accessibilityLabel).toBe('Lesson 2, Locked');
    expect(l2.props.accessibilityState.disabled).toBe(true);
  });

  it('opens an unlocked lesson', async () => {
    await renderScreen(<CourseScreen />, await installedContent());
    await fireEvent.press(await screen.findByTestId('lesson-l1'));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/lesson/[lessonId]',
      params: { lessonId: 'l1' },
    });
  });

  it('after completing lesson 1, it is completed (and replayable) and lesson 2 is unlocked', async () => {
    const c = await installedContent();
    await recordCompletion(c.db, outline, 'l1');
    await renderScreen(<CourseScreen />, c);
    const l1 = await screen.findByTestId('lesson-l1');
    expect(l1.props.accessibilityLabel).toBe('Lesson 1, Completed');
    expect(l1.props.accessibilityState.disabled).toBe(false);
    expect(screen.getByTestId('lesson-l2').props.accessibilityLabel).toBe('Lesson 2, Unlocked');
  });

  it('shows a lesson from the outline that is not on the device as not downloaded', async () => {
    const c = await installedContent(['l1']);
    await renderScreen(<CourseScreen />, c);
    const l2 = await screen.findByTestId('lesson-l2');
    expect(l2.props.accessibilityLabel).toBe('Lesson 2, Not downloaded');
    expect(l2.props.accessibilityState.disabled).toBe(true);
  });

  it('a completed lesson whose download was deleted stays completed, with a not-downloaded badge', async () => {
    const c = await installedContent(['l1']);
    await recordCompletion(c.db, outline, 'l1');
    await recordCompletion(c.db, outline, 'l2');
    await renderScreen(<CourseScreen />, c);
    const l2 = await screen.findByTestId('lesson-l2');
    expect(l2.props.accessibilityLabel).toBe('Lesson 2, Completed, not downloaded');
    // Still pressable: the runner says it needs downloading and leads to Downloads (T082).
    expect(l2.props.accessibilityState.disabled).toBe(false);
    // The badge is visual; screen readers get it from the node's label above.
    const hidden = { includeHiddenElements: true };
    expect(screen.getByTestId('lesson-l2-badge', hidden)).toBeTruthy();
    expect(screen.getByText('Not downloaded', hidden)).toBeTruthy();
    expect(screen.queryByTestId('lesson-l1-badge', hidden)).toBeNull();
    expectAccessible(screen);
  });

  it('shows an empty state when no pack is installed', async () => {
    await renderScreen(<CourseScreen />, await installedContent([]));
    expect(await screen.findByText('No lessons yet')).toBeTruthy();
  });

  it('is the Learn tab: Settings is reached by the tab bar, Downloads is pushed (T229)', async () => {
    await renderScreen(<CourseScreen />, await installedContent());
    await fireEvent.press(await screen.findByRole('button', { name: 'Downloads' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/downloads');
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
    expect(flat(screen.getByTestId('course-screen').props.style).paddingBottom).toBe(0);
  });

  it('is accessible and renders in RTL', async () => {
    const c = await installedContent();
    const s = await renderScreen(<CourseScreen />, { ...c, locale: 'qps-rtl' });
    expect(await screen.findByRole('header', { name: pseudo('Your course') })).toBeTruthy();
    await screen.findByTestId('lesson-l1');
    expectAccessible(s);
  });

  describe('sections, levels, can-do goals and Tips (T205)', () => {
    /** The fixture (sections a1 and a1b, T271) with a third section (A2) whose unit has a Tip
     * but no lesson installed. */
    const twoSections = () => {
      const fx = structuredClone(fixture);
      fx.course.sections.push({
        sectionId: 'a2',
        order: 3,
        cefrLevel: 'A2',
        jumpAheadLessonId: 'j9',
        reviewLessonId: 'sr9',
        units: [
          {
            unitId: 'u9',
            order: 1,
            stage: 'mixed',
            canDoItemId: 'en.cando.u1',
            scenarioItemId: 'en.scenario.u1',
            spineUnitId: 'fx.u9',
            tipIds: ['tip.u9'],
            recycledItemIds: [],
            keyPhraseIds: [],
            // l9 and r9 are lessons of this made-up section.
            lessons: ['l9', 'r9'],
            reviewLessonId: 'r9',
          },
        ],
      });
      return fx;
    };

    it('shows each section with its level label from the locale, in order', async () => {
      await renderScreen(<CourseScreen />, await installedContent(['l1', 'l2'], twoSections()));
      const a1 = await screen.findByTestId('level-a1');
      expect(a1.props.accessibilityRole).toBe('header');
      expect(a1.props.accessibilityLabel).toBe('Level A1, Beginner');
      expect(screen.getByTestId('level-a2').props.accessibilityLabel).toBe('Level A2, Elementary');
      const order = screen.getAllByTestId(/^section-/).map((n) => n.props.testID);
      expect(order).toEqual(['section-a1', 'section-a1b', 'section-a2']);
      // Unit numbers run across the course.
      expect(screen.getByRole('header', { name: 'Unit 4' })).toBeTruthy();
    });

    it("shows the unit's can-do goal, labelled with the base language", async () => {
      await renderScreen(<CourseScreen />, await installedContent());
      const canDo = await screen.findByTestId('cando-u1');
      expect(canDo.props.children).toBe('test can-do: recognise and use test words A to F');
      expect(canDo.props.accessibilityLanguage).toBe('en');
    });

    it('hides a withdrawn can-do goal (FR-013)', async () => {
      const c = await installedContent();
      await c.db.runAsync(
        "INSERT INTO withdrawn_items (item_id, revision) VALUES ('en.cando.u1', 1)",
      );
      await renderScreen(<CourseScreen />, c);
      await screen.findByTestId('unit-u1');
      expect(screen.queryByTestId('cando-u1')).toBeNull();
    });

    it("plays a Tip example's audio from the installed pack (decided 2026-11-29)", async () => {
      players.length = 0;
      await renderScreen(<CourseScreen />, await installedContent());
      await fireEvent.press(await screen.findByRole('button', { name: 'Guidebook' }));
      const sheet = await screen.findByTestId('tip-sheet');
      await fireEvent.press(within(sheet).getByRole('button', { name: 'Play the example' }));
      await waitFor(() => expect(players.at(-1)?.play).toHaveBeenCalled());
      expect(players.at(-1)!.uri).toMatch(/\/media\/clipP1\.m4a$/);
    });

    it("opens the unit's Tips from the course screen", async () => {
      await renderScreen(<CourseScreen />, await installedContent());
      await fireEvent.press(await screen.findByRole('button', { name: 'Guidebook' }));
      const sheet = await screen.findByTestId('tip-sheet');
      expect(within(sheet).getByText('test tip: getting started')).toBeTruthy();
      expect(within(sheet).getByText('test tip: marks')).toBeTruthy();
      await fireEvent.press(within(sheet).getByRole('button', { name: 'Got it' }));
      expect(screen.queryByTestId('tip-sheet')).toBeNull();
    });

    it('says the Tips need downloading when no lesson of the unit is installed', async () => {
      await renderScreen(<CourseScreen />, await installedContent(['l1', 'l2'], twoSections()));
      const action = await screen.findByTestId('tips-u9');
      expect(action.props.accessibilityLabel).toBe('Download a lesson to read the Tips');
      expect(action.props.accessibilityState.disabled).toBe(true);
    });

    it('unlocks across sections in course order', async () => {
      const c = await installedContent(['l1', 'l2']);
      const outline = fixtureOutline(fixture);
      // Section a1's lessons, review nodes and section review node, in course order (T271).
      for (const l of ['l1', 'l2', 'l3', 'r1', 'l4', 'r2', 'sr1']) {
        await recordCompletion(c.db, outline, l);
      }
      await renderScreen(<CourseScreen />, c);
      // l5 (section a1b) is unlocked, though it is not downloaded.
      expect((await screen.findByTestId('lesson-l5')).props.accessibilityLabel).toMatch(
        /Not downloaded$/,
      );
      const progress = await c.db.getAllAsync('SELECT lesson_id FROM unlocks ORDER BY lesson_id');
      expect(progress.map((r) => (r as { lesson_id: string }).lesson_id).sort()).toEqual(
        ['l2', 'l3', 'l4', 'l5', 'r1', 'r2', 'sr1'].sort(),
      );
    });

    it('renders sections and Tips accessibly in RTL', async () => {
      const c = await installedContent();
      const s = await renderScreen(<CourseScreen />, { ...c, locale: 'qps-rtl' });
      expect(await screen.findByRole('button', { name: pseudo('Guidebook') })).toBeTruthy();
      expectAccessible(s);
    });
  });
});

describe('unit header (T275; FR-088, FR-094)', () => {
  it("shows the unit's scenario under its can-do goal, in the base language", async () => {
    await renderScreen(<CourseScreen />, await installedContent());
    const scenario = await screen.findByTestId('scenario-u1');
    expect(
      within(scenario).getByText('test scenario: a made-up situation for unit 1'),
    ).toBeTruthy();
  });

  it('hides a withdrawn scenario', async () => {
    const c = await installedContent();
    await c.db.runAsync(
      "INSERT INTO withdrawn_items (item_id, revision) VALUES ('en.scenario.u1', 1)",
    );
    await renderScreen(<CourseScreen />, c);
    await screen.findByTestId('unit-u1');
    expect(screen.queryByTestId('scenario-u1')).toBeNull();
  });

  it('offers the Guidebook in place of Tips where the unit has key phrases', async () => {
    await renderScreen(<CourseScreen />, await installedContent());
    expect((await screen.findByTestId('guidebook-u1')).props.accessibilityLabel).toBe('Guidebook');
    expect(screen.queryByTestId('tips-u1')).toBeNull();
  });

  it('says the guidebook needs a download when none of the unit is installed', async () => {
    await renderScreen(<CourseScreen />, await installedContent());
    const action = await screen.findByTestId('guidebook-u3');
    expect(action.props.accessibilityLabel).toBe('Download a lesson to open the guidebook');
    expect(action.props.accessibilityState.disabled).toBe(true);
  });
});
