import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../../app/session';
import { Button, Card, Empty, Loading, Notice, Page } from '../../components';
import type { GiftGuide, PersonalWishlist, Product } from '../../domain/types';
import { PERSONAL_LIST_MAX_ITEMS } from '../../domain/types';
import { errText, money, newId, Select } from './shared';

export default function Guides() {
  const api = useApi();
  const [guides, setGuides] = useState<GiftGuide[] | null>(null);
  const [lists, setLists] = useState<PersonalWishlist[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [pick, setPick] = useState<Product | null>(null);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setError('');
    setGuides(null);
    Promise.all([api.getGiftGuides(), api.listMyWishlists().catch(() => [] as PersonalWishlist[])])
      .then(([g, l]) => { setGuides(g); setLists(l); })
      .catch((e) => setError(errText(e)));
  }, [api]);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    const list = lists.find((l) => l.id === target);
    if (!pick || !list) return;
    if (list.items.length >= PERSONAL_LIST_MAX_ITEMS) { setMsg(`${list.title} is full.`); return; }
    setBusy(true);
    try {
      const saved = await api.saveMyWishlist({
        id: list.id, title: list.title, theme: list.theme, visibility: list.visibility,
        items: [...list.items, { id: newId(), title: pick.title, price: pick.price, ...(pick.url ? { link: pick.url } : {}) }],
      });
      setLists((cur) => cur.map((l) => (l.id === saved.id ? saved : l)));
      setMsg(`Added ${pick.title} to ${list.title}.`);
      setPick(null);
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title="Gift guides" lead="Ideas to start from. Add any of them to one of your lists.">
      <div className="space-y-8">
        <div aria-live="polite">{msg && <Notice tone="ok">{msg}</Notice>}</div>
        {pick && (
          <Card className="space-y-4">
            <h2 className="text-[20px] font-semibold">Add {pick.title} to a list</h2>
            {lists.length === 0 ? (
              <p className="text-muted">You have no lists yet. <Link className="text-accent" to="/lists/new">Make a list</Link> first.</p>
            ) : (
              <Select label="Choose a list" value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">Select a list</option>
                {lists.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
              </Select>
            )}
            <div className="flex gap-3">
              <Button busy={busy} disabled={!target} onClick={() => void add()}>Add to list</Button>
              <Button variant="secondary" onClick={() => setPick(null)}>Cancel</Button>
            </div>
          </Card>
        )}
        {error ? (
          <div className="space-y-4"><Notice tone="error">{error}</Notice><Button variant="secondary" onClick={load}>Try again</Button></div>
        ) : !guides ? <Loading label="Loading gift guides" /> : guides.length === 0 ? (
          <Empty title="No guides yet">Check back soon.</Empty>
        ) : guides.map((g) => (
          <section key={g.id} aria-labelledby={`g-${g.id}`} className="space-y-3">
            <div>
              <h2 id={`g-${g.id}`} className="text-[24px]">{g.title}</h2>
              <p className="text-muted">{g.blurb}</p>
            </div>
            <ul className="grid gap-4 sm:grid-cols-2">
              {g.products.map((p) => (
                <li key={p.id}>
                  <Card className="flex h-full flex-col gap-2">
                    <p className="text-[17px] font-semibold">{p.title}</p>
                    <p className="text-[15px]">{money(p.price, p.currency)}</p>
                    {p.sample && <p className="text-[14px] text-muted">Sample data</p>}
                    <div className="mt-auto pt-2">
                      <Button variant="secondary" aria-label={`Add to a list: ${p.title}`} onClick={() => { setPick(p); setTarget(''); setMsg(''); }}>Add to a list</Button>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Page>
  );
}
