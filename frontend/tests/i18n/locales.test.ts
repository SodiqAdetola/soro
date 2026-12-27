// Decided 2026-11-29 (T165): the interface locales are data in `frontend/locales/locales.json`
// ({ reference, supported, pseudoRtl }), read by the app and by `soro locales lint`.
import localeConfig from '../../locales/locales.json';
import {
  MESSAGES,
  REFERENCE_LOCALE,
  SUPPORTED_LOCALES,
  isRtl,
  pickLocale,
} from '../../src/i18n/index.ts';

describe('interface locales come from locales.json', () => {
  it('supports exactly the locales the file lists, each with messages', () => {
    expect([...SUPPORTED_LOCALES]).toEqual(localeConfig.supported);
    expect(Object.keys(MESSAGES).sort()).toEqual([...localeConfig.supported].sort());
  });

  it('uses the file’s reference locale as the fallback', () => {
    expect(REFERENCE_LOCALE).toBe(localeConfig.reference);
    expect(pickLocale(['xx-YY'])).toBe(localeConfig.reference);
  });

  it('never picks the pseudo-locale from device preferences, and treats it as RTL', () => {
    expect(pickLocale([localeConfig.pseudoRtl])).toBe(localeConfig.reference);
    expect(isRtl(localeConfig.pseudoRtl as never)).toBe(true);
  });
});
