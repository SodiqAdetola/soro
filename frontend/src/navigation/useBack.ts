// The back action of a pushed screen's ScreenHeader (T229). It goes back one screen; a pushed
// screen opened with nothing beneath it (from a link, or after a reload) goes to the course
// instead, so no screen is ever left without a way back (docs/design/README.md "Navigation").
import { useRouter, type Href } from 'expo-router';
import { useCallback } from 'react';

export function useBack(fallback: Href = '/course') {
  const router = useRouter();
  return useCallback(
    () => (router.canGoBack() ? router.back() : router.replace(fallback)),
    [router, fallback],
  );
}
