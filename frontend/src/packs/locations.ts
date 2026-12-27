// Where installed packs are, as recorded in the device `packs` table (T302; data-model.md). A
// location is stored relative to the app's documents folder (`packs/<packId>@<version>`) and
// resolved against the current documents folder whenever it is read: iOS gives an app's data
// folder a new absolute path when the app is updated, and the files move with it. Full paths
// recorded before T302 still resolve (path-migration.ts converts them on start-up).

/** The app's documents folder, as a URI. */
export interface DocumentsFolder {
  documentsUri(): string;
}

const withSlash = (uri: string) => (uri.endsWith('/') ? uri : `${uri}/`);

/** True for a full path (a URI or an absolute file path), as recorded before T302. */
export const isFullPath = (stored: string): boolean =>
  /^[a-z][a-z0-9+.-]*:/i.test(stored) || stored.startsWith('/');

/** `packs/<name>` from a full path under any documents folder (including Expo Go's scoped one). */
function fromPacksFolder(full: string): string | undefined {
  const at = full.lastIndexOf('/packs/');
  return at < 0 ? undefined : full.slice(at + 1);
}

/** The location to record for a pack directory: relative to the documents folder. */
export function storedPackPath(docs: DocumentsFolder, dir: string): string {
  const root = withSlash(docs.documentsUri());
  if (dir.startsWith(root)) return dir.slice(root.length);
  return fromPacksFolder(dir) ?? dir;
}

/** The pack directory a recorded location names, under the current documents folder. */
export function resolvePackDir(docs: DocumentsFolder, stored: string): string {
  const root = withSlash(docs.documentsUri());
  if (!isFullPath(stored)) return root + stored;
  if (stored.startsWith(root)) return stored;
  const relative = fromPacksFolder(stored);
  return relative ? root + relative : stored;
}
