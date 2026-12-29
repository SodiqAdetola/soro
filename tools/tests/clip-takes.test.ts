// Which version of a clip a text stands on (research D9).
import { describe, expect, it } from 'vitest';
import { standingClip, standingClips, type ClipRow } from '../src/lib/clip-takes.ts';

const row = (version: number, approval_status: string, over: Partial<ClipRow> = {}): ClipRow => ({
  version,
  approval_status,
  ...over,
});
const stands = (...rows: ClipRow[]) => standingClip(rows)?.version;

const take = (index: number, of = 2) => ({ provenance: { take: { index, of } } });

describe('standingClip', () => {
  it('a take still to decide comes first, whatever was decided before it', () => {
    expect(stands(row(1, 'approved'), row(2, 'in_review'))).toBe(2);
    expect(stands(row(1, 'in_review'), row(2, 'changes_requested'))).toBe(1);
  });
  it('an approved take stands when a newer one was passed over', () => {
    expect(stands(row(2, 'changes_requested', take(2)), row(1, 'approved', take(1)))).toBe(1);
  });
  it('an older approved clip does not, when every newer take was sent back', () => {
    expect(stands(row(1, 'approved'), row(2, 'changes_requested'))).toBe(2);
    expect(
      stands(
        row(1, 'approved', take(1)),
        row(2, 'changes_requested', take(2)),
        row(3, 'changes_requested', take(1)),
        row(4, 'changes_requested', take(2)),
      ),
    ).toBe(4);
  });
  it('with every take sent back, the newest', () => {
    expect(stands(row(1, 'changes_requested'), row(2, 'changes_requested'))).toBe(2);
    expect(stands()).toBeUndefined();
  });
  it('not a withdrawn take, nor one of an earlier version of the text', () => {
    expect(stands(row(1, 'approved', { withdrawn: true }), row(2, 'changes_requested'))).toBe(2);
    const withdrawn = { ...take(1), withdrawn: true };
    expect(stands(row(1, 'approved', withdrawn), row(2, 'changes_requested', take(2)))).toBe(2);
  });
  it('is worked out for each text on its own', () => {
    const clip = (item_id: string, source: string, r: ClipRow) => ({
      ...r,
      item_id,
      provenance: { ...r.provenance, sourceItemId: source },
    });
    const m = standingClips([
      clip('a1', 't1', row(1, 'approved', take(1))),
      clip('a1', 't1', row(2, 'changes_requested', take(2))),
      clip('a2', 't2', row(1, 'in_review')),
    ]);
    expect([...m].map(([k, r]) => [k, r.version])).toEqual([
      ['t1', 1],
      ['t2', 1],
    ]);
  });
});
