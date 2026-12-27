// Links to the owner screens (Draft, Design approvals, Release; contracts/console-ui.md "Routes"):
// shown to the maintainer only, and only where the owner screens are in the build. A hosted build
// leaves them out (research D3), and its review gateway does not say `ownerScreens`.
import { useAuth } from '../auth/AuthProvider.tsx';
import type { ReviewGateway } from '../gateway/review.ts';
import type { Session } from '../gateway/types.ts';

export function ownerLinksShown(
  session: Pick<Session, 'isMaintainer'> | undefined,
  review: Pick<ReviewGateway, 'ownerScreens'>,
): boolean {
  return !!session?.isMaintainer && review.ownerScreens === true;
}

export function useOwnerLinks(): boolean {
  const auth = useAuth();
  return ownerLinksShown(
    auth.state.kind === 'signedIn' ? auth.state.session : undefined,
    auth.review,
  );
}
