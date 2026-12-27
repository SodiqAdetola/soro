// T114: whether a speaking attempt can start (FR-024, FR-025; research A11 "Availability"), and
// the speech routing from the signed course configuration (T117). Consent comes before the
// microphone; a denied or revoked permission, or a source that reports itself unavailable, means
// speech checking is unavailable; and a route naming a source whose adapter is not built behaves
// as `none`.
import type { SpeechSource } from '@soro/ai/interfaces';
import { speakingGate } from '../../src/speech/availability.ts';
import type { Microphone, MicrophonePermission } from '../../src/speech/microphone.ts';
import {
  resolveSpeechSource,
  sessionSpeechSource,
  SPEECH_ADAPTERS,
} from '../../src/speech/routing.ts';

const source = (
  available: Awaited<ReturnType<SpeechSource['isAvailable']>> = { available: true },
) =>
  ({
    kind: 'platform',
    isAvailable: jest.fn(async () => available),
    capture: jest.fn(),
    check: jest.fn(),
  }) as unknown as SpeechSource & { isAvailable: jest.Mock };

function mic(now: MicrophonePermission, afterRequest: MicrophonePermission = now) {
  return {
    get: jest.fn(async () => now),
    request: jest.fn(async () => afterRequest),
  } satisfies Microphone;
}

const GRANTED = { granted: true, canAskAgain: true };
const UNDECIDED = { granted: false, canAskAgain: true };
const DENIED = { granted: false, canAskAgain: false };

describe('speakingGate', () => {
  it('with no speech source, speaking is unavailable and nothing is asked', async () => {
    const m = mic(GRANTED);
    expect(await speakingGate({ source: null, consented: true, microphone: m })).toEqual({
      state: 'unavailable',
      reason: 'noSource',
    });
    expect(m.get).not.toHaveBeenCalled();
  });

  it('asks for consent before anything touches the microphone (FR-024)', async () => {
    const m = mic(UNDECIDED);
    const s = source();
    expect(await speakingGate({ source: s, consented: false, microphone: m })).toEqual({
      state: 'needsConsent',
    });
    expect(m.get).not.toHaveBeenCalled();
    expect(m.request).not.toHaveBeenCalled();
    expect(s.isAvailable).not.toHaveBeenCalled();
  });

  it('is ready with consent, permission and an available source', async () => {
    const m = mic(GRANTED);
    expect(await speakingGate({ source: source(), consented: true, microphone: m })).toEqual({
      state: 'ready',
    });
    expect(m.request).not.toHaveBeenCalled();
  });

  it('asks for the permission once when it is undecided', async () => {
    const m = mic(UNDECIDED, GRANTED);
    expect(await speakingGate({ source: source(), consented: true, microphone: m })).toEqual({
      state: 'ready',
    });
    expect(m.request).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['refused at the prompt', mic(UNDECIDED, DENIED)],
    ['denied, or revoked in system settings', mic(DENIED)],
  ])('a microphone permission %s makes speech unavailable', async (_label, m) => {
    expect(await speakingGate({ source: source(), consented: true, microphone: m })).toEqual({
      state: 'unavailable',
      reason: 'micPermissionDenied',
    });
  });

  it('never prompts when the platform will not show the prompt again', async () => {
    const m = mic(DENIED);
    await speakingGate({ source: source(), consented: true, microphone: m });
    expect(m.request).not.toHaveBeenCalled();
  });

  it('passes on the source reporting itself unavailable (offline, unsupported locale)', async () => {
    for (const reason of ['offline', 'localeUnsupported'] as const) {
      const s = source({ available: false, reason });
      expect(await speakingGate({ source: s, consented: true, microphone: mic(GRANTED) })).toEqual({
        state: 'unavailable',
        reason,
      });
    }
  });

  it('treats any failure as unavailable', async () => {
    const m = { get: jest.fn(async () => Promise.reject(new Error('boom'))), request: jest.fn() };
    expect(await speakingGate({ source: source(), consented: true, microphone: m })).toEqual({
      state: 'unavailable',
      reason: 'error',
    });
  });
});

describe('speech routing (T117)', () => {
  it('has no adapters until R-05 selects a source (T119)', () => {
    expect(Object.keys(SPEECH_ADAPTERS)).toEqual([]);
  });

  it('source "none", or a source whose adapter is not built, gives no source', () => {
    expect(resolveSpeechSource({ source: 'none' })).toBeNull();
    expect(resolveSpeechSource({ source: 'platform', locale: 'yo-NG' })).toBeNull();
    expect(sessionSpeechSource(null)).toBe('none');
  });

  it('a built adapter is made from the route', () => {
    const s = source();
    const make = jest.fn(() => s);
    const route = { source: 'gatewayVerify' as const };
    expect(resolveSpeechSource(route, { gatewayVerify: make })).toBe(s);
    expect(make).toHaveBeenCalledWith(route);
    expect(sessionSpeechSource(s)).toBe('platform');
  });
});
