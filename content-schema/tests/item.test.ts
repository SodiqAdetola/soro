// T016: ContentItem schema and review state machine.
import { describe, expect, it } from 'vitest';
import {
  REVIEW_TRANSITIONS,
  canTransition,
  contentItemSchema,
  reviewStatusSchema,
} from '../src/item.ts';
import { messages, sha, validItem } from './fixtures.ts';

const parse = (i: unknown) => contentItemSchema.safeParse(i);

describe('contentItemSchema', () => {
  it('accepts a valid approved text item', () => {
    expect(parse(validItem()).success).toBe(true);
  });

  it.each(['text', 'audio', 'image'])('accepts kind %s', (kind) => {
    const media = kind === 'text' ? {} : { mediaPath: 'media/a', sha256: sha('c'), bytes: 10 };
    expect(parse(validItem({ kind, ...media })).success).toBe(true);
  });

  it('rejects text that is not NFC', () => {
    expect(messages(parse(validItem({ text: 'bo\u0323\u0301' })))).toContain('notNfc');
  });

  it('requires text for text items and media fields for media items', () => {
    expect(messages(parse(validItem({ text: undefined })))).toContain('textRequired');
    expect(messages(parse(validItem({ kind: 'audio' })))).toContain('mediaFieldRequired');
  });

  it('requires a version of at least 1', () => {
    expect(parse(validItem({ version: 0 })).success).toBe(false);
    expect(parse(validItem({ version: 1.5 })).success).toBe(false);
  });

  describe('provenance (Principle IV)', () => {
    it('is required', () => {
      expect(parse(validItem({ provenance: undefined })).success).toBe(false);
    });
    it('aiDrafted needs provider, model and prompt', () => {
      const ai = {
        origin: 'aiDrafted',
        provider: 'p',
        model: 'm',
        promptId: 'draft.sentence',
        promptVersion: '1',
        createdAt: '2026-11-28T12:00:00Z',
      };
      expect(parse(validItem({ provenance: ai })).success).toBe(true);
      expect(parse(validItem({ provenance: { ...ai, model: undefined } })).success).toBe(false);
    });
    it('humanAuthored needs an author', () => {
      expect(
        parse(
          validItem({ provenance: { origin: 'humanAuthored', createdAt: '2026-11-28T12:00:00Z' } }),
        ).success,
      ).toBe(false);
    });
    it('rejects unknown origins', () => {
      expect(
        parse(validItem({ provenance: { origin: 'scraped', createdAt: '2026-11-28T12:00:00Z' } }))
          .success,
      ).toBe(false);
    });
  });

  describe('review', () => {
    it('approved needs a reviewer and a review time', () => {
      expect(
        messages(parse(validItem({ review: { status: 'approved', baseline: 'Standard Test' } }))),
      ).toContain('approvalNeedsReviewer');
    });
    it('a drafted item needs no reviewer', () => {
      expect(
        parse(validItem({ review: { status: 'drafted', baseline: 'Standard Test' } })).success,
      ).toBe(true);
    });
    it('a withdrawn status needs withdrawn: true', () => {
      const review = { status: 'withdrawn', baseline: 'Standard Test' };
      expect(messages(parse(validItem({ review })))).toContain('withdrawnFlagRequired');
      expect(parse(validItem({ review, withdrawn: true })).success).toBe(true);
    });
    it('rejects unknown statuses', () => {
      expect(parse(validItem({ review: { status: 'published', baseline: 'x' } })).success).toBe(
        false,
      );
    });
  });
});

describe('review state machine (data-model.md)', () => {
  it('covers every status', () => {
    expect(Object.keys(REVIEW_TRANSITIONS).sort()).toEqual([...reviewStatusSchema.options].sort());
  });
  it.each([
    ['drafted', 'auto_checked'],
    ['auto_checked', 'in_review'],
    ['in_review', 'approved'],
    ['in_review', 'changes_requested'],
    ['changes_requested', 'drafted'],
    ['approved', 'in_review'],
    ['approved', 'withdrawn'],
  ] as const)('allows %s \u2192 %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });
  it.each([
    ['drafted', 'approved'],
    ['auto_checked', 'approved'],
    ['drafted', 'in_review'],
    ['changes_requested', 'approved'],
    ['withdrawn', 'approved'],
  ] as const)('forbids %s \u2192 %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });
  it('only in_review can reach approved', () => {
    const into = reviewStatusSchema.options.filter((s) => canTransition(s, 'approved'));
    expect(into).toEqual(['in_review']);
  });
});
