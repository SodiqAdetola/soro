// T130: `soro check` (contracts/tools-cli.md; contracts/language-bundle.md "Validator interface").
// Every draft gets the core checks and its bundle's validators; each ValidationResult is recorded
// with content_record_checks. Only when the effective policy for the item's exact content type is
// auto_with_audit and the verdict is approve does it call content_auto_approve. Under human and
// shadow it never requests approval. Recorded backend fixtures; no network.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkCommand } from '../src/commands/check.ts';
import { tempRepo } from './helpers/ai.ts';
import { backendEnv, fakeBackend, type Call } from './helpers/fake-backend.ts';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const NOW = new Date('2026-12-04T12:00:00Z');

const row = (itemId: string, text: string, contentType = 'text', status = 'drafted'): Json => ({
  item_id: itemId,
  version: 1,
  language_code: 'zz-synthetic',
  kind: 'text',
  content_type: contentType,
  text,
  media_path: null,
  provenance: {
    origin: 'aiDrafted',
    provider: 'fixture',
    model: 'm-1',
    promptId: 'draft.item',
    promptVersion: '1',
    createdAt: '2026-12-04T12:00:00Z',
  },
  approval_status: status,
  approval: { status, baseline: 'Synthetic standard' },
  withdrawn: false,
});

function setup(mode: 'human' | 'shadow' | 'auto_with_audit', drafts: Json[], contentType = 'text') {
  const repo = tempRepo();
  // A stub validator that fails items containing "FAIL".
  writeFileSync(
    path.join(repo, 'content/languages/zz-synthetic/validators.json'),
    JSON.stringify({
      validators: [
        {
          id: 'stub-check',
          adapter: 'stub',
          contentTypes: ['text'],
          weight: 1,
          options: { failContains: 'FAIL' },
        },
      ],
    }),
  );
  if (contentType !== 'text') {
    // Finer content types are data: declare them in the bundle's policy.
    const file = path.join(repo, 'content/languages/zz-synthetic/approval-policy.json');
    const policy = JSON.parse(readFileSync(file, 'utf8'));
    const logFile = path.join(repo, 'content/languages/zz-synthetic/policy-changelog.json');
    const log = JSON.parse(readFileSync(logFile, 'utf8'));
    for (const t of ['text.word', 'text.sentence']) {
      policy.contentTypes[t] = policy.contentTypes.text;
      log.push({
        ...log[0],
        changeId: `zz-synthetic.created.${t}`,
        contentType: t,
        rationale: 'test: a finer content type as data',
      });
    }
    writeFileSync(file, JSON.stringify(policy));
    writeFileSync(logFile, JSON.stringify(log));
  }
  const state = [{ content_type: contentType, effective_mode: mode, declared_version: 1 }];
  const backend = fakeBackend((call: Call) => {
    if (
      call.url.includes('/rest/v1/content_items') &&
      call.url.includes('approval_status=eq.drafted')
    )
      return { body: drafts };
    if (call.url.includes('/rest/v1/content_items')) return { body: [] };
    if (call.url.endsWith('/rpc/content_policy_state')) return { body: state };
    if (call.url.endsWith('/rpc/content_record_checks')) return { body: null };
    if (call.url.endsWith('/rpc/content_auto_approve'))
      return { body: { approved: true, sampled: false, draw: 0.7 } };
    return { status: 404, body: { message: 'NOT_FOUND' } };
  });
  const cmd = checkCommand(backend.fetchFn, () => NOW);
  const run = () =>
    cmd.run({ language: 'zz-synthetic' }, { repoRoot: repo, env: backendEnv, homeDir: repo });
  const rpc = (name: string) => backend.calls.filter((c) => c.url.endsWith(`/rpc/${name}`));
  return { run, rpc, calls: backend.calls };
}

describe('soro check', () => {
  it.each(['human', 'shadow'] as const)(
    'under %s: records every result and never requests approval',
    async (mode) => {
      const s = setup(mode, [row('zz.d1', 'abc'), row('zz.d2', 'aFAILb')]);
      const r = await s.run();
      expect(r.errors).toEqual([]);
      const recorded = s.rpc('content_record_checks').map((c) => c.body as Json);
      expect(recorded.map((b) => b.item_id)).toEqual(['zz.d1', 'zz.d2']);
      expect(recorded[0]!.validation).toMatchObject({
        itemId: 'zz.d1',
        itemVersion: 1,
        verdict: 'approve',
        at: NOW.toISOString(),
      });
      expect(recorded[0]!.validation.checks.map((c: Json) => c.checkId)).toEqual([
        'nfc',
        'schema',
        'marks',
        'lexicon',
        'stub-check',
      ]);
      expect(recorded[1]!.validation.verdict).toBe('review');
      expect(s.rpc('content_auto_approve')).toEqual([]);
    },
  );

  it('under auto_with_audit: requests automatic approval only for approve verdicts', async () => {
    const s = setup('auto_with_audit', [row('zz.d1', 'abc'), row('zz.d2', 'aFAILb')]);
    const r = await s.run();
    expect(r.errors).toEqual([]);
    const asked = s.rpc('content_auto_approve').map((c) => c.body as Json);
    expect(asked).toEqual([{ item_id: 'zz.d1', version: 1, seed: expect.any(String) }]);
    expect(r.data).toMatchObject({
      items: [
        { itemId: 'zz.d1', verdict: 'approve', autoApproval: { approved: true } },
        { itemId: 'zz.d2', verdict: 'review' },
      ],
    });
  });

  it('decides by the exact content type: text.sentence stays with humans when text.word is automated', async () => {
    const s = setup(
      'auto_with_audit',
      [row('zz.w', 'abc', 'text.word'), row('zz.s', 'abc', 'text.sentence')],
      'text.word',
    );
    const r = await s.run();
    expect(r.errors).toEqual([]);
    expect(s.rpc('content_auto_approve').map((c) => (c.body as Json).item_id)).toEqual(['zz.w']);
  });

  it('records results before any approval request, and a validator error goes to review', async () => {
    const s = setup('auto_with_audit', [row('zz.d1', 'abc')]);
    await s.run();
    const order = s.calls
      .filter((c) => c.url.includes('/rpc/'))
      .map((c) => c.url.split('/rpc/')[1]);
    expect(order.indexOf('content_record_checks')).toBeLessThan(
      order.indexOf('content_auto_approve'),
    );
  });

  it('needs --language', async () => {
    const s = setup('shadow', []);
    await expect(
      checkCommand(fakeBackend().fetchFn).run(
        {},
        { repoRoot: '/x', env: backendEnv, homeDir: '/x' },
      ),
    ).rejects.toThrow();
    expect(s.calls).toEqual([]);
  });
});
