import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../../app/session';
import { Button, Card, Empty, Loading, Notice, Page } from '../../components';
import type { FollowedWishlist, SharedWishlistView, UpcomingBirthday } from '../../domain/types';
import { Chip, errText, ItemList, themeLabel } from './shared';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function birthdayText(mmdd: string) {
  const [m, d] = mmdd.split('-').map(Number);
  return MONTHS[m - 1] && d ? `${MONTHS[m - 1]} ${d}` : mmdd;
}

export default function Following() {
  const api = useApi();
  const [lists, setLists] = useState<FollowedWishlist[] | null>(null);
  const [birthdays, setBirthdays] = useState<UpcomingBirthday[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState<{ id: string; view?: SharedWishlistView; error?: string } | null>(null);

  const load = useCallback(() => {
    setError('');
    setLists(null);
    Promise.all([api.listFollowing(), api.upcomingBirthdays(30).catch(() => [] as UpcomingBirthday[])])
      .then(([l, b]) => { setLists(l); setBirthdays(b.filter((x) => x.daysAway <= 30)); })
      .catch((e) => setError(errText(e)));
  }, [api]);
  useEffect(() => { load(); }, [load]);

  const unfollow = async (l: FollowedWishlist) => {
    try {
      await api.unfollowWishlist(l.id);
      setLists((cur) => (cur ?? []).filter((x) => x.id !== l.id));
      setBirthdays((cur) => cur.filter((b) => b.listId !== l.id));
      if (open?.id === l.id) setOpen(null);
      setMsg(`You no longer follow ${l.title}.`);
    } catch (e) {
      setMsg(errText(e));
    }
  };

  const view = async (l: FollowedWishlist) => {
    setOpen({ id: l.id });
    try { setOpen({ id: l.id, view: await api.getFollowedWishlist(l.id) }); } catch (e) { setOpen({ id: l.id, error: errText(e) }); }
  };

  return (
    <Page title="Lists I follow" lead="Wish lists shared with you, and birthdays coming up.">
      <div className="space-y-8">
        <div aria-live="polite">{msg && <Notice>{msg}</Notice>}</div>
        {error ? (
          <div className="space-y-4"><Notice tone="error">{error}</Notice><Button variant="secondary" onClick={load}>Try again</Button></div>
        ) : !lists ? <Loading label="Loading lists you follow" /> : (
          <>
            <section aria-labelledby="bd-h" className="space-y-3">
              <h2 id="bd-h" className="text-[24px]">Birthdays in the next 30 days</h2>
              {birthdays.length === 0 ? <p className="text-muted">No birthdays coming up.</p> : (
                <ul className="space-y-2">
                  {birthdays.map((b) => (
                    <li key={`${b.listId}-${b.birthday}`} className="rounded-2xl bg-surface px-4 py-3">
                      <span className="font-semibold">{b.ownerName}</span>, {birthdayText(b.birthday)}
                      <span className="text-muted"> ({b.daysAway === 0 ? 'today' : b.daysAway === 1 ? 'tomorrow' : `in ${b.daysAway} days`})</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="fl-h" className="space-y-3">
              <h2 id="fl-h" className="text-[24px]">Following</h2>
              {lists.length === 0 ? (
                <Empty title="You are not following any lists">Open a link someone shared with you and choose Follow this list.</Empty>
              ) : (
                <ul className="grid gap-4 sm:grid-cols-2">
                  {lists.map((l) => (
                    <li key={l.id}>
                      <Card className="flex h-full flex-col gap-3">
                        <h3 className="text-[20px] font-semibold">{l.title}</h3>
                        <p className="text-muted">{l.ownerName}{l.ownerBirthday ? `, birthday ${birthdayText(l.ownerBirthday)}` : ''}</p>
                        <div className="flex flex-wrap gap-2"><Chip>{themeLabel(l.theme)}</Chip><Chip>{l.itemCount} {l.itemCount === 1 ? 'item' : 'items'}</Chip></div>
                        <div className="mt-auto flex flex-wrap gap-2 pt-2">
                          <Button variant="secondary" aria-label={`Open ${l.title}`} onClick={() => void view(l)}>Open</Button>
                          <Button variant="ghost" aria-label={`Unfollow ${l.title}`} onClick={() => void unfollow(l)}>Unfollow</Button>
                        </div>
                      </Card>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {open && (
              <section aria-labelledby="view-h" className="space-y-3" aria-live="polite">
                {open.error ? <Notice tone="error">{open.error}</Notice> : !open.view ? <Loading label="Loading list" /> : (
                  <Card className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h2 id="view-h" className="text-[24px]">{open.view.list.title}</h2>
                        <p className="text-muted">By {open.view.ownerName.split(' ')[0]}. Read only.</p>
                      </div>
                      <Button variant="ghost" onClick={() => setOpen(null)}>Close</Button>
                    </div>
                    {open.view.list.items.length === 0 ? <p className="text-muted">Nothing on this list yet.</p> : <ItemList items={open.view.list.items} />}
                  </Card>
                )}
              </section>
            )}
          </>
        )}
        <Link to="/lists" className="inline-flex min-h-11 items-center text-accent">Back to my lists</Link>
      </div>
    </Page>
  );
}
