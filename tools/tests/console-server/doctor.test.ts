// The console's system check (2026-12-29): `soro doctor` through the bridge. The command itself is
// tested in tools/tests/doctor.test.ts.
import { describe, expect, it } from 'vitest';
import { doctorCommand } from '../../src/commands/doctor.ts';
import { OPERATIONS } from '../../src/console-server/routes.ts';
import { fakeSupabase, maintainerToken, reviewerToken, USERS } from './auth-fixtures.ts';
import { outcomeOf, testApi } from './bridge.ts';

describe('GET /doctor', () => {
  it('gives the maintainer the report, faults included, as an answer and not a refusal', async () => {
    const backend = fakeSupabase(USERS);
    const report = { healthy: false, counts: { fault: 1, attention: 0, note: 0 }, problems: [] };
    const api = testApi({
      fetch: backend.fetchFn,
      operations: OPERATIONS,
      commands: [
        {
          ...doctorCommand(),
          run: () =>
            Promise.resolve({
              ok: false,
              data: report,
              errors: [{ code: 'BACKEND_BEHIND' }],
              warnings: [],
            }),
        },
      ],
    });
    expect(outcomeOf(await api('GET', '/doctor', maintainerToken))).toMatchObject({
      ok: true,
      data: report,
      errors: [],
    });
    expect((await api('GET', '/doctor', reviewerToken)).status).toBe(403);
  });
});
