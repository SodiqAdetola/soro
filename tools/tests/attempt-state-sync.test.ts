// T270 (TDD): the server accepts every attempt state the engine saves (data-model.md
// `lesson_attempts.state`, `attempts.state`). The engine saves `missed` since T235, but
// `sync_valid_op` (0004_sync_rpc.sql) did not list it, so every `putAttempt` op, and its whole
// batch, was refused as VALIDATION.
//
// 1. The fixture `backend/tests/fixtures/attempt-state.json` is real `Session.serialize()` output
//    (an attempt with an incorrect answer, so `missed` is not empty), and the pgTAP and Deno parity
//    tests use exactly that fixture.
// 2. The key list the server allows in an attempt state, read from the newest migration that
//    defines `sync_valid_op`, equals the keys of the engine's `AttemptState`.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Exercise, Lesson } from '@soro/content-schema';
import { createLessonSession, type AttemptState } from '@soro/engine';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const backend = path.join(repoRoot, 'backend');
const read = (rel: string) => readFileSync(path.join(backend, rel), 'utf8');

function exercise(id: string, type: Exercise['type'], modality: Exercise['modality']): Exercise {
  return {
    exerciseId: id,
    type,
    modality,
    promptItemIds: [`${id}.p`],
    optionItemIds: [],
    accepted: [{ text: 'x', itemId: `${id}.a` }],
    dependsOnItemIds: [`${id}.p`, `${id}.a`],
    practises: [`li.${id}`],
    introduces: [],
    ...(modality === 'listening' ? { accessibleAlternative: 'skip' } : {}),
  } as Exercise;
}

/** An attempt as a learner leaves it: listening off, one answer wrong, one right. */
function serialized(): AttemptState {
  const exercises = [
    exercise('e1', 'typeTranslation', 'readWrite'),
    exercise('e2', 'typeTranslation', 'readWrite'),
    exercise('e3', 'typeWhatYouHear', 'listening'),
    exercise('e4', 'typeTranslation', 'readWrite'),
  ];
  const lesson: Lesson = {
    lessonId: 'l1',
    kind: 'core' as const,
    unitId: 'u1',
    order: 1,
    exerciseIds: exercises.map((e) => e.exerciseId),
  };
  return createLessonSession(lesson, exercises, { listeningEnabled: false })
    .submit('e1', 'incorrect')
    .submit('e2', 'correct')
    .serialize();
}

const FIXTURE = 'tests/fixtures/attempt-state.json';

/** The keys `sync_valid_op` allows in a `putAttempt` state, from the newest migration defining it. */
function serverAttemptKeys(): string[] {
  const dir = path.join(backend, 'supabase/migrations');
  const defining = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .filter((f) =>
      /function public\.sync_valid_op\(/.test(readFileSync(path.join(dir, f), 'utf8')),
    );
  const sql = readFileSync(path.join(dir, defining.at(-1)!), 'utf8');
  const m = /when 'putAttempt' then[\s\S]*?sync_keys\(st\) <@ array\[([^\]]*)\]/.exec(sql);
  if (!m) throw new Error('no putAttempt state key list in sync_valid_op');
  return [...m[1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!).sort();
}

describe('attempt state sync (T270)', () => {
  it('the fixture is the engine’s serialized state, with something missed', () => {
    const fixture = JSON.parse(read(FIXTURE));
    expect(fixture).toEqual(serialized());
    expect(fixture.missed.length).toBeGreaterThan(0);
    expect(fixture.seenItems.length).toBeGreaterThan(0);
    expect(fixture.skippedModalities.length).toBeGreaterThan(0);
  });

  it('the pgTAP and parity tests push that exact state', () => {
    const compact = JSON.stringify(JSON.parse(read(FIXTURE)));
    expect(read('tests/pgtap/sync.test.sql')).toContain(compact);
    expect(read('tests/functions/sync-parity.test.ts')).toContain('../fixtures/attempt-state.json');
  });

  it('the server allows exactly the keys of the engine’s AttemptState', () => {
    // serialize() writes every key, optional ones included, so its keys are the type's keys.
    const engineKeys = Object.keys(serialized()).sort();
    const all: Record<keyof AttemptState, true> = {
      v: true,
      lessonId: true,
      queue: true,
      answered: true,
      skipped: true,
      skippedModalities: true,
      position: true,
      seenItems: true,
      missed: true,
    };
    expect(engineKeys).toEqual(Object.keys(all).sort());
    expect(serverAttemptKeys()).toEqual(engineKeys);
  });
});
