// The policy-drift job (T189; contracts/language-bundle.md "Publishing and drift detection").
// It reads each language's approval-policy.json and policy-changelog.json from this public
// repository's `main` over HTTPS with no credentials, compares them with the server's
// approval_policy_state and approval_policy_changes, and keeps one GitHub issue (label
// `policy-drift`) per finding: opened, updated on later runs, closed once resolved. Its only
// credential is a fine-grained token with Issues read and write on this repository; it never
// writes repository contents. Findings, highest severity first:
//   mismatch:<lang>:<type>          an effective mode that differs from main's declared mode with no
//                                   unsynced reversion to explain it (critical);
//   autoRevert:<changeId>           a reversion main's change log does not record yet;
//   unpublished:<lang>@<v>          a declared version on main that is not published;
//   missing-on-main:<lang>@<v>      a published version that is not on main;
//   fetch-failures                  three failed fetches of main in a row.
// It sets synced_to_bundle when it sees a change on main.

export type PolicyRow = {
  language_code: string;
  content_type: string;
  declared_version: number;
  declared_mode: string;
  effective_mode: string;
};
export type ChangeRow = { id: string; language_code: string; content_type: string; reason: string };

export type DriftStore = {
  policyState(): Promise<PolicyRow[]>;
  unsyncedChanges(): Promise<ChangeRow[]>;
  markSynced(ids: string[]): Promise<void>;
  failures(): Promise<number>;
  setFailures(n: number): Promise<void>;
};

export type DriftDeps = {
  store: DriftStore;
  fetch: typeof fetch;
  /** e.g. https://raw.githubusercontent.com/<owner>/<repo>/main */
  rawBase: string;
  /** https://api.github.com */
  apiBase: string;
  /** <owner>/<repo> */
  repo: string;
  /** The Issues-only token. */
  token: string;
};

export type Finding = { key: string; severity: 'critical' | 'high' | 'medium'; detail: string };

export const LABEL = 'policy-drift';
export const FAILURES_BEFORE_ISSUE = 3;
const titleOf = (key: string) => `[${LABEL}] ${key}`;
const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2 } as const;

type MainBundle = {
  version: number;
  contentTypes: Record<string, { mode: string }>;
  changeIds: Set<string>;
};

export function createPolicyDrift(deps: DriftDeps) {
  const api = (path: string, init: RequestInit = {}) =>
    deps.fetch(`${deps.apiBase}/repos/${deps.repo}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${deps.token}`,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
      },
    });

  async function fetchMain(lang: string): Promise<MainBundle> {
    const get = async (file: string) => {
      const res = await deps.fetch(`${deps.rawBase}/content/languages/${lang}/${file}`);
      if (!res.ok) throw new Error(`fetch ${file}: ${res.status}`);
      return await res.json();
    };
    const policy = await get('approval-policy.json');
    const log = (await get('policy-changelog.json')) as { changeId: string }[];
    return {
      version: policy.version,
      contentTypes: policy.contentTypes,
      changeIds: new Set(log.map((c) => c.changeId)),
    };
  }

  /** Opens, updates and closes issues so that exactly the current findings are open. */
  async function reconcile(findings: Finding[], onlyKeys?: (key: string) => boolean) {
    const res = await api(`/issues?labels=${LABEL}&state=open&per_page=100`);
    if (!res.ok) throw new Error(`list issues: ${res.status}`);
    const open = (await res.json()) as { number: number; title: string; body: string }[];
    const byTitle = new Map(open.map((i) => [i.title, i]));
    for (const f of findings) {
      const title = titleOf(f.key);
      const body = `Severity: **${f.severity}**\n\n${f.detail}\n\nOpened by the policy-drift job (docs/dev/policy-drift.md).`;
      const existing = byTitle.get(title);
      if (!existing) {
        await api('/issues', {
          method: 'POST',
          body: JSON.stringify({ title, body, labels: [LABEL] }),
        });
      } else if (existing.body !== body) {
        await api(`/issues/${existing.number}`, {
          method: 'PATCH',
          body: JSON.stringify({ body }),
        });
      }
    }
    const current = new Set(findings.map((f) => titleOf(f.key)));
    for (const i of open) {
      const key = i.title.replace(`[${LABEL}] `, '');
      if (!current.has(i.title) && (!onlyKeys || onlyKeys(key))) {
        await api(`/issues/${i.number}`, {
          method: 'PATCH',
          body: JSON.stringify({ state: 'closed', state_reason: 'completed' }),
        });
      }
    }
  }

  return async function run(): Promise<{ findings: Finding[]; failures: number }> {
    const state = await deps.store.policyState();
    const languages = [...new Set(state.map((s) => s.language_code))].sort();
    let mains: Map<string, MainBundle>;
    try {
      mains = new Map(
        await Promise.all(languages.map(async (l) => [l, await fetchMain(l)] as const)),
      );
    } catch (e) {
      const failures = (await deps.store.failures()) + 1;
      await deps.store.setFailures(failures);
      if (failures >= FAILURES_BEFORE_ISSUE) {
        const f: Finding = {
          key: 'fetch-failures',
          severity: 'high',
          detail: `Reading the bundles from main failed ${failures} times in a row: ${(e as Error).message}`,
        };
        await reconcile([f], (k) => k === 'fetch-failures');
        return { findings: [f], failures };
      }
      return { findings: [], failures };
    }
    await deps.store.setFailures(0);

    const findings: Finding[] = [];
    const changes = await deps.store.unsyncedChanges();
    const seen = changes
      .filter((c) => mains.get(c.language_code)?.changeIds.has(c.id))
      .map((c) => c.id);
    await deps.store.markSynced(seen);
    const pendingReverts = changes.filter((c) => c.reason === 'autoRevert' && !seen.includes(c.id));
    for (const c of pendingReverts) {
      findings.push({
        key: `autoRevert:${c.id}`,
        severity: 'medium',
        detail: `The server reverted ${c.language_code} ${c.content_type} to shadow (${c.id}), and main's change log does not record it. Run \`soro policy sync --language ${c.language_code}\` and merge.`,
      });
    }
    for (const lang of languages) {
      const main = mains.get(lang)!;
      const rows = state.filter((s) => s.language_code === lang);
      const published = Math.max(...rows.map((r) => r.declared_version));
      if (main.version > published) {
        findings.push({
          key: `unpublished:${lang}@${main.version}`,
          severity: 'high',
          detail: `Version ${main.version} of the ${lang} policy is on main but not published (published: ${published}). Run \`soro policy publish --language ${lang}\`.`,
        });
        continue;
      }
      if (published > main.version) {
        findings.push({
          key: `missing-on-main:${lang}@${published}`,
          severity: 'high',
          detail: `Version ${published} of the ${lang} policy is published but main has version ${main.version}.`,
        });
        continue;
      }
      for (const r of rows) {
        const declared = main.contentTypes[r.content_type]?.mode;
        const explained = pendingReverts.some(
          (c) => c.language_code === lang && c.content_type === r.content_type,
        );
        if (declared !== undefined && r.effective_mode !== declared && !explained) {
          findings.push({
            key: `mismatch:${lang}:${r.content_type}`,
            severity: 'critical',
            detail: `${lang} ${r.content_type} is effectively ${r.effective_mode}, but main declares ${declared}, and no reversion explains it.`,
          });
        }
      }
    }
    findings.sort(
      (a, b) =>
        SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.key.localeCompare(b.key),
    );
    await reconcile(findings);
    return { findings, failures: 0 };
  };
}
