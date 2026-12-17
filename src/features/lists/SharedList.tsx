import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useSession } from '../../app/session';
import { Button, Card, Empty, Loading, Notice, Page } from '../../components';
import type { SharedWishlistView } from '../../domain/types';
import { Chip, errText, ItemList, themeLabel } from './shared';

export default function SharedList() {
  const { api, session } = useSession();
  const { code = '' } = useParams();
  const [view, setView] = useState<SharedWishlistView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(() => {
    if (!api) return;
    setLoading(true);
    setError('');
    api.viewSharedWishlist(code).then(setView).catch(() => setError('We could not find this list. The link may be wrong, or the owner made it private.')).finally(() => setLoading(false));
  }, [api, code]);
  useEffect(() => { load(); }, [load]);

  const toggle = async () => {
    if (!view || !api) return;
    setBusy(true);
    setMsg('');
    try {
      if (view.following) { await api.unfollowWishlist(view.list.id); setMsg('You no longer follow this list.'); }
      else { await api.followWishlist(code); setMsg('You are following this list.'); }
      setView({ ...view, following: !view.following });
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Page title="Wish list"><Loading label="Loading list" /></Page>;
  if (error || !view) {
    return (
      <Page title="Wish list">
        <Notice tone="error">{error}</Notice>
        <div className="mt-4"><Button variant="secondary" onClick={load}>Try again</Button></div>
      </Page>
    );
  }
  const first = view.ownerName.trim().split(/\s+/)[0];
  return (
    <Page title={view.list.title} lead={`A list from ${first}.`} narrow>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-3">
          <Chip>{themeLabel(view.list.theme)}</Chip>
          {session ? (
            <Button variant={view.following ? 'secondary' : 'primary'} busy={busy} onClick={() => void toggle()}>
              {view.following ? 'Unfollow this list' : 'Follow this list'}
            </Button>
          ) : (
            <Link to={`/sign-in?next=${encodeURIComponent(`/s/${code}`)}`} className="inline-flex min-h-11 items-center rounded-full bg-accent px-5 text-[15px] font-medium text-accent-ink">Follow this list</Link>
          )}
        </div>
        <div aria-live="polite">{msg && <Notice>{msg}</Notice>}</div>
        {view.list.items.length === 0 ? <Empty title="Nothing here yet">{first} has not added anything.</Empty> : (
          <Card><ItemList items={view.list.items} /></Card>
        )}
      </div>
    </Page>
  );
}
