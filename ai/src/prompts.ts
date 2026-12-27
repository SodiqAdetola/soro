// Prompt templates (ai/prompts/README.md; contracts/ai-interface.md "Prompts"). A prompt file is
// `ai/prompts/<task>/<version>.md`: YAML-style frontmatter, then the body. Placeholders are
// `{{name}}`, filled from the request input (objects and arrays as JSON).
export type PromptFrontmatter = {
  task: string;
  version: string;
  outputSchema: string;
  languageCodes: string[];
  changelog: string;
};

export type Prompt = { frontmatter?: PromptFrontmatter; body: string };

export interface PromptStore {
  load(id: string, version: string): Prompt;
}

export class PromptError extends Error {}

/** Parses the small frontmatter subset prompts use: `key: value` and `key: [a, b]`. */
export function parsePrompt(source: string): Required<Prompt> {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(source.replace(/\r\n/g, '\n'));
  if (!m) throw new PromptError('missing frontmatter');
  const fields: Record<string, string | string[]> = {};
  for (const line of m[1]!.split('\n')) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const kv = /^([A-Za-z][A-Za-z0-9]*):\s*(.*)$/.exec(line);
    if (!kv) throw new PromptError(`bad frontmatter line: ${line}`);
    const raw = kv[2]!.trim();
    fields[kv[1]!] = raw.startsWith('[')
      ? raw
          .replace(/^\[|\]$/g, '')
          .split(',')
          .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
          .filter(Boolean)
      : raw.replace(/^['"]|['"]$/g, '');
  }
  const need = ['task', 'version', 'outputSchema', 'languageCodes', 'changelog'] as const;
  for (const k of need) if (fields[k] === undefined) throw new PromptError(`missing ${k}`);
  if (!Array.isArray(fields.languageCodes)) throw new PromptError('languageCodes is a list');
  return {
    frontmatter: fields as unknown as PromptFrontmatter,
    body: m[2]!.trim(),
  };
}

export function renderPrompt(body: string, input: Readonly<Record<string, unknown>>): string {
  return body.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, k: string) => {
    if (!Object.hasOwn(input, k)) throw new PromptError(`missing input "${k}"`);
    const v = input[k];
    return typeof v === 'string' ? v : JSON.stringify(v);
  });
}
