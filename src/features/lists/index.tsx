import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../../app/session';
import { Button, Card, Empty, Loading, Notice, Page, ShareInvite } from '../../components';
import type { PersonalWishlist } from '../../domain/types';
import { Chip, errText, themeLabel } from './shared';

export default function MyLists() {
  const api = useApi();
  const [lists, setLists] = useState<PersonalWishlist[] | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    setError('');
    setLists(null);
    api.listMyWishlists().then(setLists).catch((e) => setError(errText(e)));
  }, [api]);
  useEffect(() => { load(); }, [load]);

  const shareUrl = (l: PersonalWishlist) => `${window.location.origin}/s/${l.shareCode}`;
  const share = async (l: PersonalWishlist) => {
    const link = shareUrl(l);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: l.title, text: `Here is my wish list, ${l.title}:`, url: link });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    setOpen(l.id);
    try {
      await navigator.clipboard.writeText(link);
      setMsg(`Link to ${l.title} copied.`);
    } catch {
      setMsg(`Copy this link: ${link}`);
    }
  };

  return (
    <Page title="My lists" lead="Keep wish lists for any occasion and share them with a link.">
      <div className="space-y-6">
        <div className="flex flex-wrap gap-3">
          <Link to="/lists/new" className="inline-flex min-h-11 items-center rounded-full bg-accent px-5 text-[15px] font-medium text-accent-ink">New list</Link>
          <Link to="/following" className="inline-flex min-h-11 items-center px-3 text-accent">Lists I follow</Link>
          <Link to="/guides" className="inline-flex min-h-11 items-center px-3 text-accent">Gift guides</Link>
        </div>
        <div aria-live="polite">{msg && <Notice tone="ok">{msg}</Notice>}</div>
        {error ? (
          <div className="space-y-4">
            <Notice tone="error">{error}</Notice>
            <Button variant="secondary" onClick={load}>Try again</Button>
          </div>
        ) : !lists ? <Loading label="Loading your lists" /> : lists.length === 0 ? (
          <Empty title="No lists yet">Make your first list and share it with the people who buy you gifts.</Empty>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {lists.map((l) => (
              <li key={l.id}>
                <Card className="flex h-full flex-col gap-3">
                  <h2 className="text-[20px] font-semibold">{l.title}</h2>
                  <div className="flex flex-wrap gap-2">
                    <Chip>{themeLabel(l.theme)}</Chip>
                    <Chip>{l.items.length} {l.items.length === 1 ? 'item' : 'items'}</Chip>
                    <Chip>{l.visibility === 'link' ? 'Anyone with the link' : 'Private'}</Chip>
                  </div>
                  <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    <Link to={`/lists/${l.id}`} aria-label={`Edit ${l.title}`} className="inline-flex min-h-11 items-center rounded-full bg-bg px-5 text-[15px] font-medium">Edit</Link>
                    {l.visibility === 'link' && (
                      <Button variant="secondary" aria-label={`Share ${l.title}`} onClick={() => void share(l)}>Share</Button>
                    )}
                  </div>
                  {open === l.id && l.visibility === 'link' && (
                    <ShareInvite title={l.title} text={`Here is my wish list, ${l.title}:`} url={shareUrl(l)} label="Share the list" />
                  )}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Page>
  );
}
