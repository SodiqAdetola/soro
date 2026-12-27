// Network-sensitive steps (T296): while a lesson records or checks speech, background downloads
// (the pack restore) wait, so they never compete with the check for the connection.
let active = 0;

/** Runs `step` as a network-sensitive step. */
export async function networkSensitive<T>(step: () => Promise<T>): Promise<T> {
  active += 1;
  try {
    return await step();
  } finally {
    active -= 1;
  }
}

export const networkSensitiveActive = () => active > 0;
