// Turns account and email-code errors into what the account screens show (T097; FR-043;
// Principle V: locale keys, never server text).
import type { MessageKey } from '../i18n/index.ts';
import type { CodeError } from './email-code.ts';

export type Shown = { key: MessageKey; values?: Record<string, string | number> };

export function codeErrorMessage(e: CodeError): Shown {
  switch (e.error) {
    case 'INVALID_EMAIL':
      return { key: 'account.email.invalid' };
    case 'INVALID_CODE_FORMAT':
    case 'WRONG_CODE':
      return { key: 'account.email.wrongCode' };
    case 'TAKEN':
      return { key: 'account.email.taken' };
    case 'RATE_LIMITED':
      return e.retryAfterSeconds <= 0
        ? { key: 'account.email.rateLimitedNow' }
        : {
            key: 'account.email.rateLimited',
            values: { minutes: Math.max(1, Math.ceil(e.retryAfterSeconds / 60)) },
          };
    case 'OFFLINE':
      return { key: 'account.offline' };
    default:
      return { key: 'account.error' };
  }
}

export function accountErrorMessage(e: 'OFFLINE' | 'OFFLINE_REQUIRED' | 'TAKEN' | 'FAILED'): Shown {
  if (e === 'OFFLINE' || e === 'OFFLINE_REQUIRED') return { key: 'account.offline' };
  if (e === 'TAKEN') return { key: 'account.email.taken' };
  return { key: 'account.error' };
}
