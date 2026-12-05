// UUIDv7 IDs for attempts, outcomes and sync ops (data-model.md `sync_outbox.op_id`).
import { UUIDV7, uuidv7 } from '../../src/lib/uuidv7.ts';

describe('uuidv7', () => {
  it('has the version 7 and RFC 9562 variant bits', () => {
    for (let i = 0; i < 50; i++) expect(uuidv7()).toMatch(UUIDV7);
  });

  it('encodes the millisecond timestamp first, so IDs sort by time', () => {
    const t = Date.UTC(2026, 10, 29, 12, 0, 0);
    expect(uuidv7(t).replace(/-/g, '').slice(0, 12)).toBe(t.toString(16).padStart(12, '0'));
    expect(uuidv7(t) < uuidv7(t + 1)).toBe(true);
  });

  it('is random after the timestamp', () => {
    const t = 1_800_000_000_000;
    expect(uuidv7(t)).not.toBe(uuidv7(t));
  });
});
