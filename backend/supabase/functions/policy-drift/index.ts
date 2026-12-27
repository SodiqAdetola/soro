// policy-drift Edge Function entry point (T189). Run daily by pg_cron and at once by the reversion
// transaction (pg_net), both in migration 0009. Secrets (docs/dev/policy-drift.md):
//   POLICY_DRIFT_GITHUB_TOKEN  fine-grained token: this repository only, Issues read and write;
//   POLICY_DRIFT_REPO          <owner>/<repo>.
import { adminClient } from '../_shared/db.ts';
import { createPolicyDrift, type DriftStore } from './handler.ts';

const db = adminClient();
const repo = Deno.env.get('POLICY_DRIFT_REPO')!;

const store: DriftStore = {
  async policyState() {
    const { data, error } = await db
      .from('approval_policy_state')
      .select('language_code,content_type,declared_version,declared_mode,effective_mode');
    if (error) throw error;
    return data;
  },
  async unsyncedChanges() {
    const { data, error } = await db
      .from('approval_policy_changes')
      .select('id,language_code,content_type,reason')
      .eq('synced_to_bundle', false);
    if (error) throw error;
    return data;
  },
  async markSynced(ids) {
    if (!ids.length) return;
    const { error } = await db
      .from('approval_policy_changes')
      .update({ synced_to_bundle: true })
      .in('id', ids);
    if (error) throw error;
  },
  async failures() {
    const { data, error } = await db
      .from('policy_drift_status')
      .select('consecutive_failures')
      .eq('id', 1)
      .maybeSingle();
    if (error) throw error;
    return data?.consecutive_failures ?? 0;
  },
  async setFailures(n) {
    const { error } = await db
      .from('policy_drift_status')
      .upsert({ id: 1, consecutive_failures: n, last_run_at: new Date().toISOString() });
    if (error) throw error;
  },
};

const run = createPolicyDrift({
  store,
  fetch,
  rawBase: `https://raw.githubusercontent.com/${repo}/main`,
  apiBase: 'https://api.github.com',
  repo,
  token: Deno.env.get('POLICY_DRIFT_GITHUB_TOKEN')!,
});

Deno.serve(async () => {
  const result = await run();
  return Response.json({ findings: result.findings.map((f) => f.key), failures: result.failures });
});
