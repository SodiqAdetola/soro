// Language profiles for frontend tests, loaded through the engine (deeply frozen, validated).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { loadProfile, type LanguageProfile } from '@soro/engine';

export function profile(code: string): LanguageProfile {
  const file = path.resolve(__dirname, '../../../content/languages', code, 'profile.json');
  const r = loadProfile(JSON.parse(readFileSync(file, 'utf8')));
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
}
