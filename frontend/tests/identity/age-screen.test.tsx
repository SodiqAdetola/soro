// T084: the neutral age screen (FR-044; research A10; spec US5 scenario 5; quickstart 1 and 2).
// The cutoff is never shown, the date of birth is never stored, only the result is saved in
// `age_screen`, a blocked result survives relaunch, and a region outside the launch markets is
// never admitted (data-model.md RegionalAgePolicy.default).
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import policyFile from '../../../content/policy/regional-age-policy.json';
import { AgeScreen } from '../../app/age-screen.tsx';
import { DbProvider } from '../../src/db/context.tsx';
import { migrate, type Db } from '../../src/db/index.ts';
import { I18nProvider, type Locale } from '../../src/i18n/index.ts';
import {
  AGE_POLICY,
  evaluateAge,
  loadAgeResult,
  parseDob,
  type AgeResult,
} from '../../src/identity/age.ts';
import { expectAccessible, type HostNode } from '../helpers/a11y.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { pseudo } from '../helpers/render-rtl.tsx';
import { TestShell } from '../helpers/safe-area.tsx';

jest.mock('expo-router', () => ({ useRouter: () => ({ replace: jest.fn() }) }));

const TODAY = new Date('2026-11-29T10:00:00Z');

async function freshDb() {
  const db = memoryDb();
  await migrate(db);
  return db;
}

async function show(
  db: Db,
  {
    country = 'GB' as string | null,
    onAdmitted = jest.fn(),
    scheme = 'light' as 'light' | 'dark',
    locale = 'en' as Locale,
  } = {},
) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestShell scheme={scheme}>
      <DbProvider db={db}>
        <I18nProvider locale={locale}>{children}</I18nProvider>
      </DbProvider>
    </TestShell>
  );
  const utils = await render(
    <AgeScreen country={country} today={() => TODAY} onAdmitted={onAdmitted} />,
    { wrapper },
  );
  return { ...utils, onAdmitted };
}

async function enterDob(day: string, month: string, year: string) {
  await fireEvent.changeText(await screen.findByLabelText('Day'), day);
  await fireEvent.changeText(screen.getByLabelText('Month'), month);
  await fireEvent.changeText(screen.getByLabelText('Year'), year);
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
}

/** Every piece of text on screen, plus every accessibility label and hint. */
function allText(root: Pick<HostNode, 'queryAll'>): string {
  const parts: string[] = [];
  for (const n of root.queryAll(() => true)) {
    for (const c of n.children ?? []) if (typeof c === 'string') parts.push(c);
    for (const p of ['accessibilityLabel', 'accessibilityHint', 'placeholder']) {
      if (typeof n.props?.[p] === 'string') parts.push(n.props[p]);
    }
  }
  return parts.join(' | ');
}

/** No number that could reveal the cutoff, and no words about a minimum age. */
function expectNoCutoff(text: string) {
  expect(text).not.toMatch(/\b1[0-9]\b|\b2[01]\b/);
  expect(text).not.toMatch(
    /\b(thirteen|eighteen|minimum|old enough|too young|under|over|at least|age limit)\b/i,
  );
}

async function dumpAllTables(db: Db): Promise<string> {
  const tables = await db.getAllAsync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table'",
  );
  const rows: unknown[] = [];
  for (const { name } of tables) rows.push(await db.getAllAsync(`SELECT * FROM "${name}"`));
  return JSON.stringify(rows);
}

describe('evaluateAge (pure)', () => {
  const at = (iso: string) =>
    parseDob({ day: iso.slice(8, 10), month: iso.slice(5, 7), year: iso.slice(0, 4) });

  it('admits at or above the country minimum, with the band computed on the device', () => {
    const dob = (iso: string) => {
      const d = at(iso);
      if (d === 'invalid') throw new Error(iso);
      return d;
    };
    const r = (iso: string, country: string | null) =>
      evaluateAge(dob(iso), TODAY, country, AGE_POLICY);
    expect(r('1990-03-04', 'GB')).toEqual<AgeResult>({
      admitted: true,
      band: 'adult',
      policyVersion: AGE_POLICY.version,
      country: 'GB',
    });
    expect(r('2013-11-29', 'US')).toMatchObject({ admitted: true, band: '13-17' }); // 13 today
    expect(r('2013-11-30', 'US')).toMatchObject({ admitted: false, band: null }); // 13 tomorrow
    expect(r('2008-11-29', 'CA')).toMatchObject({ admitted: true, band: 'adult' }); // 18 today
    expect(r('2008-11-30', 'CA')).toMatchObject({ admitted: true, band: '13-17' });
  });

  it('never admits a region outside the launch markets, or no region at all', () => {
    const d = at('1990-03-04');
    if (d === 'invalid') throw new Error('dob');
    expect(evaluateAge(d, TODAY, 'FR', AGE_POLICY)).toEqual({
      admitted: false,
      band: null,
      policyVersion: AGE_POLICY.version,
      country: 'FR',
    });
    expect(evaluateAge(d, TODAY, 'NG', AGE_POLICY).admitted).toBe(false);
    expect(evaluateAge(d, TODAY, null, AGE_POLICY).admitted).toBe(false);
  });

  it('rejects impossible and future dates', () => {
    expect(parseDob({ day: '31', month: '02', year: '2000' })).toBe('invalid');
    expect(parseDob({ day: '1', month: '13', year: '2000' })).toBe('invalid');
    expect(parseDob({ day: 'x', month: '1', year: '2000' })).toBe('invalid');
    expect(parseDob({ day: '1', month: '1', year: '99' })).toBe('invalid');
    expect(parseDob({ day: '29', month: '2', year: '2004' })).toEqual({
      year: 2004,
      month: 2,
      day: 29,
    });
  });

  it('uses the regional policy data file (T087), validated', () => {
    expect(AGE_POLICY).toEqual(policyFile);
    expect(Object.keys(AGE_POLICY.countries).sort()).toEqual(['CA', 'GB', 'US']);
    expect(AGE_POLICY.default).toEqual({ admit: false });
  });
});

describe('Age screen', () => {
  it('asks for a date of birth without revealing the cutoff', async () => {
    const db = await freshDb();
    const s = await show(db);
    await screen.findByLabelText('Day');
    expectNoCutoff(allText(s.container as never));
    expectAccessible(s as never);
  });

  it('admits an adult in the UK, stores only the result, and never the date of birth', async () => {
    const db = await freshDb();
    const { onAdmitted } = await show(db);
    await enterDob('04', '03', '1990');
    await waitFor(() => expect(onAdmitted).toHaveBeenCalled());
    expect(await loadAgeResult(db)).toEqual<AgeResult>({
      admitted: true,
      band: 'adult',
      policyVersion: AGE_POLICY.version,
      country: 'GB',
    });
    const row = await db.getFirstAsync<Record<string, unknown>>('SELECT * FROM age_screen');
    expect(Object.keys(row!).sort()).toEqual([
      'admitted',
      'at',
      'band',
      'country',
      'id',
      'policy_version',
    ]);
    const dump = await dumpAllTables(db);
    expect(dump).not.toContain('1990');
    expect(dump).not.toMatch(/"04"|"03"/);
  });

  it('admits a 13-17 learner with the teen band', async () => {
    const db = await freshDb();
    const { onAdmitted } = await show(db, { country: 'US' });
    await enterDob('01', '06', '2011');
    await waitFor(() => expect(onAdmitted).toHaveBeenCalled());
    expect(await loadAgeResult(db)).toMatchObject({ admitted: true, band: '13-17', country: 'US' });
    expect(await dumpAllTables(db)).not.toContain('2011');
  });

  it('blocks below the minimum with a neutral message, and stays blocked after relaunch', async () => {
    const db = await freshDb();
    const first = await show(db);
    await enterDob('01', '01', '2014');
    const message = await screen.findByTestId('age-blocked');
    expect(first.onAdmitted).not.toHaveBeenCalled();
    expectNoCutoff(allText(first.container as never));
    expect(message).toBeTruthy();
    expect(screen.queryByLabelText('Day')).toBeNull();
    expect(await loadAgeResult(db)).toEqual({
      admitted: false,
      band: null,
      policyVersion: AGE_POLICY.version,
      country: 'GB',
    });
    expect(await dumpAllTables(db)).not.toContain('2014');
    await first.unmount();

    // Relaunch: the stored block is shown at once, with no form to retry (spec Assumptions).
    const again = await show(db);
    expect(await screen.findByTestId('age-blocked')).toBeTruthy();
    expect(screen.queryByLabelText('Day')).toBeNull();
    expect(again.onAdmitted).not.toHaveBeenCalled();
  });

  it('blocks an adult whose region is not a launch market (FR)', async () => {
    const db = await freshDb();
    const { onAdmitted } = await show(db, { country: 'FR' });
    await enterDob('04', '03', '1990');
    expect(await screen.findByTestId('age-blocked')).toBeTruthy();
    expect(onAdmitted).not.toHaveBeenCalled();
    expect(await loadAgeResult(db)).toMatchObject({ admitted: false, country: 'FR' });
  });

  it('asks again for an impossible date, and stores nothing', async () => {
    const db = await freshDb();
    const s = await show(db);
    await enterDob('31', '02', '2000');
    expect(await screen.findByText('Please enter a real date.')).toBeTruthy();
    expect(await loadAgeResult(db)).toBeNull();
    expectNoCutoff(allText(s.container as never));
  });

  it('goes straight on when already admitted', async () => {
    const db = await freshDb();
    const first = await show(db);
    await enterDob('04', '03', '1990');
    await waitFor(() => expect(first.onAdmitted).toHaveBeenCalledTimes(1));
    await first.unmount();
    const again = await show(db);
    await waitFor(() => expect(again.onAdmitted).toHaveBeenCalledTimes(1));
  });

  it('renders in the dark theme and in the RTL pseudo-locale', async () => {
    const db = await freshDb();
    await show(db, { scheme: 'dark' });
    expect(await screen.findByLabelText('Day')).toBeTruthy();
    await screen.unmount();
    await show(db, { locale: 'qps-rtl' });
    expect(await screen.findByLabelText(pseudo('Day'))).toBeTruthy();
  });
});
