// The course preview's reads (spec 002 T087; US8; contracts/local-api.md "Course preview";
// FR-031, FR-032). Review-only, read-only: the outline as `pack build` writes it, with the
// language profiles; a lesson as its pack carries it; its media through the bridge. The preview
// never calls a write operation, and its own store is in the browser's memory.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { spineSchema } from '@soro/content-schema';
import { loadBundle } from '../../lib/bundle.ts';
import { spineFile } from '../../lib/content-roots.ts';
import { previewLesson, previewOutline } from '../../lib/preview.ts';
import { readCourseMedia } from '../media.ts';
import { refuse } from '../auth.ts';
import { operation } from '../operation.ts';
import { courseFor } from './common.ts';

const notFound = (code: string, message: string) => {
  const r = refuse(404, code, message);
  return { status: r.status, body: r.outcome };
};

export const previewOperations = [
  operation({
    method: 'GET',
    path: '/courses/:courseId/preview/outline',
    gateway: 'R',
    async handle({ params, session, config }) {
      const course = courseFor(config, session, params.courseId!);
      if (!course.ok) return course.result;
      const found = spineFile(
        {},
        {
          ...config.ctx,
          env: {
            ...config.ctx.env,
            ...(config.roots.courses ? { SORO_COURSES_ROOT: config.roots.courses } : {}),
          },
        },
        course.dir,
      );
      const spine = found.ok
        ? spineSchema.safeParse(JSON.parse(readFileSync(found.file, 'utf8')))
        : undefined;
      const c = JSON.parse(readFileSync(path.join(course.dir, 'course.json'), 'utf8')) as {
        targetLanguage: string;
        baseLanguage: string;
      };
      const languages = path.join(config.ctx.repoRoot, 'content', 'languages');
      const profile = (code: string) => {
        const f = path.join(languages, code, 'profile.json');
        return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as unknown) : null;
      };
      const bundle = loadBundle(path.join(config.ctx.repoRoot, 'content'), c.targetLanguage);
      return {
        ok: true,
        data: {
          outline: previewOutline(course.dir, spine?.success ? spine.data : undefined),
          profiles: { target: profile(c.targetLanguage), base: profile(c.baseLanguage) },
          audio: bundle.ok && bundle.value.tts.provider !== 'none',
        },
        errors: [],
        warnings: [],
      };
    },
  }),
  operation({
    method: 'GET',
    path: '/courses/:courseId/preview/lessons/:lessonId',
    gateway: 'R',
    async handle({ params, session, config }) {
      const course = courseFor(config, session, params.courseId!);
      if (!course.ok) return course.result;
      const lesson = previewLesson(course.dir, params.lessonId!);
      if (!lesson) return notFound('LESSON_NOT_FOUND', params.lessonId!);
      return { ok: true, data: lesson, errors: [], warnings: [] };
    },
  }),
  operation({
    method: 'GET',
    path: '/media/item/:itemId/:version',
    gateway: 'R',
    handle: ({ params, session, config }) =>
      readCourseMedia(config.roots, session, params.itemId!, Number(params.version)),
  }),
];
