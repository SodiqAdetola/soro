// Spec 002 T031: the console token is read from the startup link's fragment once, kept for the
// tab in sessionStorage, and removed from the address bar at once.
import {
  consoleToken,
  forgetConsoleToken,
  takeConsoleToken,
} from '../src/gateway/console-token.ts';

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('console token hand-over', () => {
  it('takes the token from the fragment, keeps it, and clears the address bar', () => {
    window.history.replaceState(null, '', '/c/zz/u/u1/text?x=1#console-token=abc_DEF-123');
    expect(takeConsoleToken()).toBe('abc_DEF-123');
    expect(window.location.hash).toBe('');
    expect(window.location.pathname + window.location.search).toBe('/c/zz/u/u1/text?x=1');
    expect(window.sessionStorage.getItem('soro.consoleToken')).toBe('abc_DEF-123');
    expect(window.localStorage.length).toBe(0);
  });

  it('uses the kept token when the address has none', () => {
    window.sessionStorage.setItem('soro.consoleToken', 'kept');
    expect(takeConsoleToken()).toBe('kept');
    expect(consoleToken()).toBe('kept');
  });

  it('has none without a startup link, and forgets a refused one', () => {
    expect(takeConsoleToken()).toBeUndefined();
    window.sessionStorage.setItem('soro.consoleToken', 'old');
    forgetConsoleToken();
    expect(consoleToken()).toBeUndefined();
  });

  it('ignores a fragment that is not a console token', () => {
    window.history.replaceState(null, '', '/#section-2');
    expect(takeConsoleToken()).toBeUndefined();
    expect(window.location.hash).toBe('#section-2');
  });
});
