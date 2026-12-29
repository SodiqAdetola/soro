// `POST /decisions` (spec 002 T038; contracts/local-api.md "Text review", "Audio review"): one
// call of `soro review decide`, so the records and refusals are the command line's. The body names
// the course (to find a sentence's or learning item's parts) and, for one item, an optional
// version (a take). A command's refusal, such as requestChanges without a note, comes back
// unchanged.
import { z } from 'zod';
import { operation } from '../operation.ts';
import { courseFor } from './common.ts';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);

export const decisionBody = z.strictObject({
  courseId: id,
  target: z.union([
    z.strictObject({ sentence: id }),
    z.strictObject({ learningItem: id }),
    z.strictObject({ unitTexts: id }),
    z.strictObject({ item: id }),
  ]),
  version: z.int().min(1).optional(),
  pass: z.enum(['text', 'audio']),
  decision: z.enum(['approve', 'requestChanges']),
  note: z.string().max(2000).optional(),
  except: z.array(id).max(100).optional(),
});

export const decisionOperations = [
  operation({
    method: 'POST',
    path: '/decisions',
    saves: 'review decisions',
    gateway: 'R',
    body: decisionBody,
    async handle({ body, session, config, run }) {
      const course = courseFor(config, session, body.courseId);
      if (!course.ok) return course.result;
      const t = body.target;
      return run('review decide', {
        course: body.courseId,
        ...('sentence' in t ? { sentence: t.sentence } : {}),
        ...('learningItem' in t ? { 'learning-item': t.learningItem } : {}),
        ...('unitTexts' in t ? { 'unit-texts': t.unitTexts } : {}),
        ...('item' in t ? { item: t.item } : {}),
        ...(body.version !== undefined ? { version: String(body.version) } : {}),
        pass: body.pass,
        ...(body.decision === 'approve' ? { approve: true } : { 'request-changes': true }),
        ...(body.note !== undefined ? { note: body.note } : {}),
        ...(body.except?.length ? { except: body.except.join(',') } : {}),
      });
    },
  }),
];
