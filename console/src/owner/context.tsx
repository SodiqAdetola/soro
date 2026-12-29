// The OwnerGateway for owner screens (spec 002 T033, T035). Only owner modules import this, and a
// hosted build leaves them all out.
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { localOwnerGateway, type OwnerGateway } from '../gateway/owner.ts';

const OwnerContext = createContext<OwnerGateway | null>(null);

export function OwnerProvider({ children }: { children: ReactNode }) {
  const { bridge } = useAuth();
  const owner = useMemo(() => localOwnerGateway(bridge), [bridge]);
  return <OwnerContext.Provider value={owner}>{children}</OwnerContext.Provider>;
}

export function useOwner(): OwnerGateway {
  const o = useContext(OwnerContext);
  if (!o) throw new Error('useOwner outside OwnerProvider');
  return o;
}
