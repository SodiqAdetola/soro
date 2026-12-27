// The console token's hand-over (spec 002 T031; contracts/local-api.md "Local server security"
// step 4). `soro console` prints `http://127.0.0.1:<port>/#console-token=<token>`. The fragment
// never reaches a server: the app reads it once at start-up, keeps it in sessionStorage (closing
// the browser forgets it) and removes it from the address bar at once, so it is not left in the
// history or copied with the address. A token the bridge refuses is forgotten.
const KEY = 'soro.consoleToken';
const FRAGMENT = /^#console-token=([A-Za-z0-9_-]+)$/;

type Win = Pick<Window, 'location' | 'history' | 'sessionStorage'>;

/** Takes the token from the address if it is there, else the one kept for this tab. */
export function takeConsoleToken(win: Win = window): string | undefined {
  const m = FRAGMENT.exec(win.location.hash);
  if (m) {
    win.sessionStorage.setItem(KEY, m[1]!);
    win.history.replaceState(
      win.history.state,
      '',
      `${win.location.pathname}${win.location.search}`,
    );
    return m[1];
  }
  return win.sessionStorage.getItem(KEY) ?? undefined;
}

export const consoleToken = (win: Pick<Window, 'sessionStorage'> = window) =>
  win.sessionStorage.getItem(KEY) ?? undefined;

export function forgetConsoleToken(win: Pick<Window, 'sessionStorage'> = window) {
  win.sessionStorage.removeItem(KEY);
}
