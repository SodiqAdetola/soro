// The delivery backend for the pack manager (T077): `list_packs` for sizes before download
// (FR-059), `pack-download-url` for short-lived signed URLs (T076), and Range GETs on them.
import type { Backend } from '../api/client.ts';
import type { PackRemote, PackTarget, RangeResponse } from './manager.ts';

export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;

const CONTENT_RANGE = /^bytes (\d+)-(\d+)\/(\d+)$/;

/** GET with a Range header. Accepts only a 206 whose Content-Range starts where we asked. */
export async function fetchRange(
  fetchFn: FetchFn,
  url: string,
  start: number,
  end: number,
): Promise<RangeResponse> {
  const res = await fetchFn(url, { headers: { Range: `bytes=${start}-${end}` } });
  if (res.status !== 206) return { status: res.status };
  const m = CONTENT_RANGE.exec(res.headers.get('content-range') ?? '');
  if (!m || Number(m[1]) !== start) return { status: 0 };
  return { status: 206, bytes: new Uint8Array(await res.arrayBuffer()), total: Number(m[3]) };
}

export function backendPackRemote(
  backend: Backend,
  fetchFn: FetchFn = (i, init) => fetch(i, init),
): PackRemote & { listPacks(courseId: string): Promise<(PackTarget & { lessonId: string })[]> } {
  return {
    async signUrls(target, paths) {
      const r = await backend.invoke<{ urls: Record<string, string> }>('pack-download-url', {
        packId: target.packId,
        packVersion: target.packVersion,
        paths,
      });
      return r.urls;
    },
    fetchRange: (url, start, end) => fetchRange(fetchFn, url, start, end),
    async listPacks(courseId) {
      return backend.rpc<(PackTarget & { lessonId: string })[]>('list_packs', {
        course_id: courseId,
      });
    },
  };
}

/** The outline endpoints (T190): `latest_outline` and `pack-download-url` for the outline files. */
export function backendOutlineRemote(
  backend: Backend,
  fetchFn: FetchFn = (i, init) => fetch(i, init),
): import('./outline.ts').OutlineRemote {
  return {
    latestOutline: (courseId) =>
      backend.rpc<{ courseId: string; courseVersion: string } | null>('latest_outline', {
        course_id: courseId,
      }),
    async signUrls(target, paths) {
      const r = await backend.invoke<{ urls: Record<string, string> }>('pack-download-url', {
        courseId: target.courseId,
        courseVersion: target.courseVersion,
        paths,
      });
      return r.urls;
    },
    async fetchText(url) {
      const res = await fetchFn(url, {});
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    },
  };
}
