// A tagged result type used across the engine's public API.
export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };
