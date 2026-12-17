import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Notice, Page } from '../../components';
import { useApi } from '../../app/session';
import { occasionPreset } from '../../domain/types';
import type { GroupDetail } from '../../domain/types';

export interface Wording {
  /** Full giver name, e.g. "Secret Santa" or "Secret Eidi". */
  giver: string;
  /** Short form used after "your", e.g. "Santa" for Christmas. */
  short: string;
  exchange: string;
  emoji: string;
}

export function wordingFor(occasion?: string): Wording {
  const p = occasionPreset(occasion);
  return { giver: p.giver, short: p.giver === 'Secret Santa' ? 'Santa' : p.giver, exchange: p.exchange, emoji: p.emoji ?? '' };
}

/** Loads the group for wording and exchange type. Never throws; falls back to default wording. */
export function useGroupInfo(id: string): { group: GroupDetail | null; ready: boolean; w: Wording; inPerson: boolean } {
  const api = useApi();
  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    setReady(false);
    Promise.resolve()
      .then(() => api.getGroup(id))
      .then((g) => { if (live) setGroup(g ?? null); })
      .catch(() => { if (live) setGroup(null); })
      .finally(() => { if (live) setReady(true); });
    return () => { live = false; };
  }, [api, id]);
  return { group, ready, w: wordingFor(group?.occasion), inPerson: group?.exchangeType === 'white-elephant' };
}

export function InPersonNotice({ id, title }: { id: string; title: string }) {
  return (
    <Page title={title} narrow>
      <Notice tone="info">This exchange is played in person. See the turn order on the group page.</Notice>
      <p className="mt-6"><Link className="text-accent" to={`/groups/${id}`}>Back to group</Link></p>
    </Page>
  );
}
