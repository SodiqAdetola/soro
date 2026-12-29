// The audio review's clip player (spec 002 T053; contracts/local-api.md "Local server security"
// step 4). Clips are fetched from the bridge with both tokens and played from `blob:` URLs, so no
// request goes without the console token. The next clips are fetched ahead of time, so a clip
// starts within 150 ms of Space or an arrow (plan "Performance goals"). "Play all" plays a list in
// order and stops on Esc. The state is reported for the screen to show in words.
export type AudioLike = {
  src: string;
  play(): Promise<void>;
  pause(): void;
  currentTime: number;
  onended: (() => void) | null;
  onerror: (() => void) | null;
};

export type PlayerState =
  | { kind: 'idle' }
  | { kind: 'loading'; url: string }
  | { kind: 'playing'; url: string; all: boolean }
  | { kind: 'paused'; url: string }
  | { kind: 'failed'; url: string };

export type PlayerDeps = {
  fetchClip: (url: string) => Promise<Blob | undefined>;
  createAudio?: () => AudioLike;
  createObjectURL?: (b: Blob) => string;
  revokeObjectURL?: (u: string) => void;
  onChange: (state: PlayerState) => void;
};

export type ClipPlayer = ReturnType<typeof createClipPlayer>;

export function createClipPlayer(deps: PlayerDeps) {
  const createAudio = deps.createAudio ?? (() => new Audio() as unknown as AudioLike);
  const toUrl = deps.createObjectURL ?? ((b: Blob) => URL.createObjectURL(b));
  const revoke = deps.revokeObjectURL ?? ((u: string) => URL.revokeObjectURL(u));
  const cache = new Map<string, Promise<string | undefined>>();
  const failed = new Set<string>();
  let audio: AudioLike | undefined;
  let state: PlayerState = { kind: 'idle' };
  /** Bumped by every new play or stop, so a "play all" in progress knows it was interrupted. */
  let run = 0;

  const set = (s: PlayerState) => {
    state = s;
    deps.onChange(s);
  };

  function load(url: string): Promise<string | undefined> {
    if (!cache.has(url)) {
      cache.set(
        url,
        deps.fetchClip(url).then(
          (b) => {
            if (!b) failed.add(url);
            return b ? toUrl(b) : undefined;
          },
          () => {
            failed.add(url);
            return undefined;
          },
        ),
      );
    }
    return cache.get(url)!;
  }

  /** Plays one clip to its end; resolves when it ends, fails or is interrupted. */
  async function playOne(
    url: string,
    all: boolean,
    token: number,
  ): Promise<'ended' | 'failed' | 'interrupted'> {
    set({ kind: 'loading', url });
    const src = await load(url);
    if (token !== run) return 'interrupted';
    if (!src) {
      set({ kind: 'failed', url });
      return 'failed';
    }
    audio?.pause();
    const a = createAudio();
    audio = a;
    a.src = src;
    return new Promise((resolve) => {
      a.onended = () => {
        if (token === run) set({ kind: 'idle' });
        resolve('ended');
      };
      a.onerror = () => {
        failed.add(url);
        if (token === run) set({ kind: 'failed', url });
        resolve('failed');
      };
      a.play().then(
        () => token === run && set({ kind: 'playing', url, all }),
        () => {
          failed.add(url);
          if (token === run) set({ kind: 'failed', url });
          resolve('failed');
        },
      );
    });
  }

  return {
    get state() {
      return state;
    },
    /** Whether a clip could not be fetched or played. */
    hasFailed: (url: string) => failed.has(url),
    /** Fetches clips ahead of time (the next two, typically). */
    preload(urls: readonly string[]) {
      for (const u of urls) void load(u);
    },
    /** Checks that a clip can be fetched; resolves false when it cannot. */
    async check(url: string) {
      return (await load(url)) !== undefined;
    },
    play(url: string) {
      const token = ++run;
      void playOne(url, false, token);
    },
    /** Space: pause the playing clip, resume a paused one, or play `url`. */
    toggle(url: string) {
      if (state.kind === 'playing' && state.url === url && audio) {
        audio.pause();
        return set({ kind: 'paused', url });
      }
      if (state.kind === 'paused' && state.url === url && audio) {
        void audio.play().then(() => set({ kind: 'playing', url, all: false }));
        return;
      }
      this.play(url);
    },
    /** Plays every clip in order; `onEach` says which is playing. Stops on `stop()`. */
    async playAll(urls: readonly string[], onEach?: (url: string, i: number) => void) {
      const token = ++run;
      for (const [i, url] of urls.entries()) {
        if (token !== run) return;
        onEach?.(url, i);
        if (urls[i + 1]) void load(urls[i + 1]!);
        const r = await playOne(url, true, token);
        if (r === 'interrupted') return;
      }
      if (token === run) set({ kind: 'idle' });
    },
    stop() {
      run++;
      audio?.pause();
      if (audio) audio.currentTime = 0;
      set({ kind: 'idle' });
    },
    dispose() {
      this.stop();
      for (const p of cache.values()) void p.then((u) => u && revoke(u));
      cache.clear();
    },
  };
}
