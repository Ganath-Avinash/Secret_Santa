import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { getApi } from '../api';
import type { SantaApi, Session } from '../api/contract';

interface Ctx {
  api: SantaApi | null;
  session: Session | null;
  ready: boolean;
  refresh(): Promise<void>;
}
const SessionCtx = createContext<Ctx>({ api: null, session: null, ready: false, refresh: async () => {} });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [api, setApi] = useState<SantaApi | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    const a = await getApi();
    setApi(a);
    setSession(await a.currentSession());
    setReady(true);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const value = useMemo(() => ({ api, session, ready, refresh }), [api, session, ready, refresh]);
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export const useSession = () => useContext(SessionCtx);

/** Returns the api once ready. Screens under RequireAuth can rely on it. */
export function useApi(): SantaApi {
  const { api } = useContext(SessionCtx);
  if (!api) throw new Error('useApi called before the session was ready');
  return api;
}
