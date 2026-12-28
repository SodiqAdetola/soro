// 2026-12-28: a console left open while Soro was updated said Yoruba had no voice, and that "the
// action wasn't recorded". Whether a language has audio is decided from tts.json's voices alone, a
// language file that cannot be read is named with what is wrong, and a console older than its own
// code says to start it again.
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentPullCommand } from '../../src/commands/content-pull.ts';
import { statusCommand } from '../../src/commands/status.ts';
import { codeAge } from '../../src/console-server/code-age.ts';
import { commandRunner, OPERATIONS, type BridgeConfig } from '../../src/console-server/routes.ts';
import { languageHasVoices } from '../../src/lib/voices.ts';
import { read, setup, write } from '../helpers/draft.ts';
import { fakeSupabase, maintainerToken, USERS } from './auth-fixtures.ts';
import { outcomeOf, testApiAt } from './bridge.ts';
import { contentHandler } from './content-backend.ts';

const COURSE = 'zz-synthetic-dev';
const LANGUAGE = 'zz-synthetic';

const voice = (key: string) => ({ key, voiceId: `voice_${key}`, style: null });
const VOICES = {
  languageCode: LANGUAGE,
  provider: 'google',
  model: 'some-model',
  voices: [voice('one'), voice('two'), voice('three')],
  sampleRateHz: 24000,
  phoneticInput: { supported: false, formats: [] },
};

function world() {
  const s = setup([]);
  const content = path.join(s.root, 'content');
  const file = (part: string) => path.join(content, 'languages', LANGUAGE, part);
  const backend = fakeSupabase(USERS, contentHandler([]));
  const commands = [statusCommand(backend.fetchFn), contentPullCommand(backend.fetchFn)];
  const roots = { courses: path.join(content, 'fixtures'), drafts: s.draftsDir };
  const api = testApiAt(s.root, {
    fetch: backend.fetchFn,
    commands,
    operations: OPERATIONS,
    roots,
  });
  const hasAudio = async () =>
    (
      outcomeOf(await api('GET', '/courses', maintainerToken)).data as {
        courseId: string;
        hasAudio: boolean;
      }[]
    ).find((c) => c.courseId === COURSE)!.hasAudio;
  /** As a newer Soro would write it: a key this one does not know. */
  const newerProfile = () =>
    write(file('profile.json'), { ...read(file('profile.json')), fromANewerSoro: true });
  return { s, content, file, hasAudio, newerProfile, api, commands, roots, backend };
}

describe('whether a language has audio', () => {
  it('several voices: yes', async () => {
    const w = world();
    write(w.file('tts.json'), VOICES);
    expect(languageHasVoices(w.content, LANGUAGE)).toBe(true);
    expect(await w.hasAudio()).toBe(true);
  });

  it('several voices, and another language file that cannot be read: still yes', async () => {
    const w = world();
    write(w.file('tts.json'), VOICES);
    w.newerProfile();
    expect(await w.hasAudio()).toBe(true);
  });

  it('provider "none", no voices, or no tts.json: no', async () => {
    const w = world();
    write(w.file('tts.json'), { languageCode: LANGUAGE, provider: 'none' });
    expect(await w.hasAudio()).toBe(false);
    write(w.file('tts.json'), { ...VOICES, voices: [] });
    expect(await w.hasAudio()).toBe(false);
    expect(languageHasVoices(w.content, 'no-such-language')).toBe(false);
  });

  it('soro status asks for clips by the same rule', async () => {
    const w = world();
    const clipsAsked = async (tts: object) => {
      write(w.file('tts.json'), tts);
      const before = w.backend.calls.length;
      const r = await w.commands[0]!.run(
        { course: COURSE, drafts: w.s.draftsDir },
        {
          ...w.s.ctx,
          env: { ...w.s.ctx.env, SORO_ADMIN_ACCESS_TOKEN: maintainerToken },
        },
      );
      expect(r.errors).toEqual([]);
      return w.backend.calls.slice(before).some((c) => c.url.includes('kind=eq.audio'));
    };
    w.newerProfile();
    expect(await clipsAsked(VOICES)).toBe(true);
    expect(await clipsAsked({ languageCode: LANGUAGE, provider: 'none' })).toBe(false);
  });
});

describe('a step that stops on a language file', () => {
  const pull = (w: ReturnType<typeof world>, outdated: boolean) =>
    commandRunner(
      {
        ctx: w.s.ctx,
        commands: w.commands,
        roots: w.roots,
        outdated: () => outdated,
      } as unknown as BridgeConfig,
      maintainerToken,
    )('content pull', { course: COURSE });

  it('names the file and what is wrong', async () => {
    const w = world();
    w.newerProfile();
    const r = await pull(w, false);
    expect(r.errors.map((e) => e.code)).toEqual(['BUNDLE_INVALID']);
    expect(r.errors[0]!.message).toContain(`${LANGUAGE}/profile.json`);
    expect(r.errors[0]!.message).toContain('fromANewerSoro');
  });

  it('in a console older than the code on disk, says that first', async () => {
    const w = world();
    w.newerProfile();
    const r = await pull(w, true);
    expect(r.errors.map((e) => e.code)).toEqual(['CONSOLE_OUTDATED', 'BUNDLE_INVALID']);
  });

  it('knows its code changed only when a source file is newer than at the start', () => {
    const w = world();
    const dir = path.join(w.s.root, 'tools/src/lib');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'a.ts');
    writeFileSync(file, '');
    const outdated = codeAge(w.s.root);
    expect(outdated()).toBe(false);
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    expect(outdated()).toBe(true);
  });
});
