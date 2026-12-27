// T096: the account invitation (FR-041, FR-042, FR-044; US5 scenarios 3 and 4). It appears after
// the first completed lesson, then not until another unit is completed; only on the
// lesson-complete screen (never mid-lesson); always dismissible; with the at-risk notice where
// progress cannot survive a reinstall; and with neutral wording for 13-17s.
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import teen from '../../locales/en/invite.json';
import { LessonComplete } from '../../app/lesson/complete.tsx';
import { LessonRunner } from '../../app/lesson/[lessonId].tsx';
import type { Db } from '../../src/db/index.ts';
import { Invitation } from '../../src/identity/Invitation.tsx';
import { completedUnitCount, shouldInvite } from '../../src/identity/invitation-schedule.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { renderWithProviders } from '../helpers/render.tsx';
import { fixtureOutline } from '../helpers/packs.ts';
import { fixture, installedContent, renderScreen } from '../helpers/screen.tsx';
import { colors } from '../../src/ui/theme.generated.ts';
import type { HostNode } from '../helpers/a11y.ts';

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => {},
}));
beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => jest.restoreAllMocks());

async function identity(db: Db, over: { anonymous?: boolean; band?: string; safe?: boolean } = {}) {
  await db.runAsync(
    "INSERT INTO identity (id, identity_id, is_anonymous, age_band, reinstall_safe, device_id) VALUES (1, 'u1', ?, ?, ?, 'dev')",
    over.anonymous === false ? 0 : 1,
    over.band ?? 'adult',
    over.safe === false ? 0 : 1,
  );
}

async function complete(c: Awaited<ReturnType<typeof installedContent>>, lessonId: string) {
  const r = await renderScreen(<LessonComplete lessonId={lessonId} />, c);
  // "Lesson complete!", or "Review complete" after a review node (T276).
  await screen.findByText(/complete/);
  await waitFor(async () =>
    expect(
      await c.db.getFirstAsync('SELECT 1 FROM completions WHERE lesson_id = ?', lessonId),
    ).not.toBeNull(),
  );
  return r;
}

describe('shouldInvite (schedule)', () => {
  const base = { isAnonymous: true, completedLessons: 1, completedUnits: 0, state: null };
  it('invites after the first completed lesson, and never a signed-in learner', () => {
    expect(shouldInvite({ ...base, completedLessons: 0 })).toBe(false);
    expect(shouldInvite(base)).toBe(true);
    expect(shouldInvite({ ...base, isAnonymous: false })).toBe(false);
  });
  it('after a showing, waits for at least one more completed unit', () => {
    const state = { shownCount: 1, unitsCompleted: 0 };
    expect(shouldInvite({ ...base, completedLessons: 3, state })).toBe(false);
    expect(shouldInvite({ ...base, completedLessons: 3, completedUnits: 1, state })).toBe(true);
    expect(
      shouldInvite({ ...base, completedUnits: 1, state: { shownCount: 2, unitsCompleted: 1 } }),
    ).toBe(false);
  });
  it('counts a unit once its review node is completed (FR-100)', () => {
    const outline = fixtureOutline(fixture);
    expect(completedUnitCount(outline, new Set(['l1']))).toBe(0);
    expect(completedUnitCount(outline, new Set(['l1', 'l2', 'l3']))).toBe(0);
    expect(completedUnitCount(outline, new Set(['l1', 'l2', 'l3', 'r1']))).toBe(1);
  });
});

describe('on the lesson-complete screen', () => {
  it('appears after the first lesson; "Not now" dismisses it; it returns only after the unit', async () => {
    const c = await installedContent(['l1', 'l2', 'l3', 'r1']);
    await identity(c.db);
    await complete(c, 'l1');
    expect(await screen.findByTestId('invitation')).toBeTruthy();
    expectAccessible(screen as never);
    await fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByTestId('invitation')).toBeNull();
    await screen.unmount();

    // Replaying lesson 1: no unit newly completed, so no invitation.
    await complete(c, 'l1');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('invitation')).toBeNull();
    await screen.unmount();

    // Lessons 2 and 3 do not complete the unit yet; its review node does, and the invitation
    // may appear again.
    for (const l of ['l2', 'l3']) {
      await complete(c, l);
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByTestId('invitation')).toBeNull();
      await screen.unmount();
    }
    await complete(c, 'r1');
    expect(await screen.findByTestId('invitation')).toBeTruthy();
  });

  it('"Create an account" opens the email sign-up', async () => {
    const c = await installedContent();
    await identity(c.db);
    await complete(c, 'l1');
    await fireEvent.press(await screen.findByRole('button', { name: 'Create an account' }));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/account/email',
      params: { mode: 'create' },
    });
  });

  it('is never shown to a signed-in learner', async () => {
    const c = await installedContent();
    await identity(c.db, { anonymous: false });
    await complete(c, 'l1');
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('invitation')).toBeNull();
  });

  it('never appears mid-lesson', async () => {
    const c = await installedContent();
    await identity(c.db);
    await c.db.runAsync("INSERT INTO completions (lesson_id, hlc) VALUES ('l1', NULL)");
    await renderScreen(<LessonRunner lessonId="l2" />, c);
    await screen.findByTestId('lesson-screen');
    expect(screen.queryByTestId('invitation')).toBeNull();
  });
});

const flatten = (style: unknown) =>
  (StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>;

describe('Invitation card on surface (calls to action never use brand-field; README "Colour")', () => {
  it.each(['light', 'dark'] as const)(
    'is a surface card with text, muted body and a primary Create button (%s)',
    async (scheme) => {
      const c = colors[scheme];
      await renderWithProviders(
        <Invitation
          ageBand="adult"
          reinstallSafe={false}
          onCreate={() => {}}
          onDismiss={() => {}}
        />,
        { scheme },
      );
      const card = flatten(screen.getByTestId('invitation').props.style);
      expect(card.backgroundColor).toBe(c.surface);
      expect(flatten(screen.getByText(teen.adult.title).props.style).color).toBe(c.text);
      expect(flatten(screen.getByText(teen.adult.body).props.style).color).toBe(c.textMuted);
      expect(flatten(screen.getByTestId('invitation-at-risk').props.style).color).toBe(c.text);
      const create = screen.getByRole('button', { name: teen.create });
      expect(flatten(create.props.style).backgroundColor).toBe(c.primary);
      const notNow = screen.getByRole('button', { name: teen.notNow });
      expect(flatten(notNow.props.style).backgroundColor).toBe('transparent');
    },
  );

  it('leaves the medallion as the only brand-field element on the lesson-complete screen', async () => {
    const c = await installedContent();
    await identity(c.db);
    await complete(c, 'l1');
    await screen.findByTestId('invitation');
    const brand = (screen as unknown as { container: HostNode }).container.queryAll(
      (n) => flatten(n.props.style).backgroundColor === colors.light.brandField,
    );
    expect(brand.map((n) => n.props.testID)).toEqual(['celebration']);
  });
});

describe('Invitation card', () => {
  it('shows the at-risk notice only where progress cannot survive a reinstall', async () => {
    await renderWithProviders(
      <Invitation ageBand="adult" reinstallSafe onCreate={jest.fn()} onDismiss={jest.fn()} />,
    );
    expect(screen.queryByTestId('invitation-at-risk')).toBeNull();
    await screen.unmount();
    await renderWithProviders(
      <Invitation
        ageBand="adult"
        reinstallSafe={false}
        onCreate={jest.fn()}
        onDismiss={jest.fn()}
      />,
      { scheme: 'dark' },
    );
    expect(screen.getByTestId('invitation-at-risk')).toBeTruthy();
  });

  it('uses the neutral invite.teen.* wording for 13-17s, with no urgency or loss words', async () => {
    await renderWithProviders(
      <Invitation
        ageBand="13-17"
        reinstallSafe={false}
        onCreate={jest.fn()}
        onDismiss={jest.fn()}
      />,
    );
    expect(screen.getByText(teen.teen.title)).toBeTruthy();
    expect(screen.getByText(teen.teen.atRisk)).toBeTruthy();
    expect(screen.queryByText(teen.adult.title)).toBeNull();
    const words = Object.values(teen.teen).join(' ');
    expect(words).not.toMatch(
      /\b(lose|lost|loss|risk|hurry|now|before it's too late|don't miss|safe)\b/i,
    );
  });
});
