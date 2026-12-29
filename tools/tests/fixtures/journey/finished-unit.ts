// Writes a designed course (tests/helpers/designed-course.ts) whose first unit alone is finished, and
// prints where: `{ courses, content, spine }`. For trying a test build of one unit (FR-046) by hand
// and in CI, without a real course: see frontend/tests/packs/test-build.test.tsx.
import path from 'node:path';
import { designed, read, write, type Json } from '../../helpers/designed-course.ts';

const d = designed();
for (const f of ['learning-items.json', 'sentences.json']) {
  const file = path.join(d.courseDir, f);
  write(
    file,
    read<Json[]>(file).filter((x) => x.unitId === 'u1'),
  );
}
await d.generate({ unit: 'u1' });
process.stdout.write(
  `${JSON.stringify({ courses: path.dirname(d.courseDir), content: d.root, spine: d.spineFile })}\n`,
);
