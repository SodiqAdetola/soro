// Input validation for Edge Functions (constitution Principle IX: validate all network input).
import type { ZodType } from 'zod';
import { HttpError } from './errors.ts';

/** Parses the request body as JSON and validates it. Throws VALIDATION (400) on any problem;
 * the issue paths and codes are returned as `details` (no user-facing text). */
export async function parseJsonBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError('VALIDATION', { details: [{ path: [], code: 'invalid_json' }] });
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new HttpError('VALIDATION', {
      details: result.error.issues.map((i) => ({ path: i.path.map(String), code: i.code })),
    });
  }
  return result.data;
}
