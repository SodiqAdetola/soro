// Unicode normalisation (contracts/engine-api.md "Normalisation"; constitution Principle II).
//
// All comparison in the engine happens on NFC text. This uses the platform's
// String.prototype.normalize, which the start-up self-check (./self-check.ts) verifies before any
// answer is graded (research R-04). If the pre-release Android check (T158) finds the platform
// faulty, a pure-JS NFC implementation is vendored here as plain ECMAScript.

/** Returns `text` in Unicode NFC. Idempotent. */
export function normalize(text: string): string {
  return text.normalize('NFC');
}
