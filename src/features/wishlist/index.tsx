import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApi } from '../../app/session';
import { Button, Card, Empty, Field, Loading, Notice, Page } from '../../components';
import { LIMITS } from '../../domain/types';
import { wordingFor } from '../gift/occasion';
import type { GroupDetail, Product, WishItem } from '../../domain/types';

const newId = () => `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const blank = (): WishItem => ({ id: newId(), title: '' });

function money(n: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${n} ${currency}`;
  }
}
function dateText(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.');

export default function Wishlist() {
  const api = useApi();
  const { id = '' } = useParams();
  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [items, setItems] = useState<WishItem[]>([]);
  const [savedSnap, setSavedSnap] = useState('[]');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);
  const [overBudget, setOverBudget] = useState<string[]>([]);
  const [showErrors, setShowErrors] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [g, w] = await Promise.all([api.getGroup(id), api.getWishlist(id)]);
      setGroup(g);
      setItems(w);
      setSavedSnap(JSON.stringify(w));
    } catch (e) {
      setLoadError(errText(e));
    } finally {
      setLoading(false);
    }
  }, [api, id]);
  useEffect(() => { void load(); }, [load]);

  const dirty = JSON.stringify(items) !== savedSnap;
  useEffect(() => {
    if (!dirty) return;
    const warn = (ev: BeforeUnloadEvent) => { ev.preventDefault(); ev.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const edit = (next: WishItem[]) => { setItems(next); setSaved(false); };
  const update = (itemId: string, patch: Partial<WishItem>) =>
    edit(items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)));
  const remove = (itemId: string) => edit(items.filter((it) => it.id !== itemId));
  const move = (index: number, dir: -1 | 1) => {
    const to = index + dir;
    if (to < 0 || to >= items.length) return;
    const next = items.slice();
    [next[index], next[to]] = [next[to], next[index]];
    edit(next);
  };
  const full = items.length >= LIMITS.wishlistMax;
  const addBlank = () => { if (!full) edit([...items, blank()]); };
  const addProduct = (p: Product) => {
    if (full) return;
    edit([...items, { id: newId(), title: p.title, price: p.price, ...(p.url ? { link: p.url } : {}) }]);
  };

  const filled = items.filter((i) => i.title.trim());
  const tooFew = filled.length < LIMITS.wishlistMin;
  const hasBlankTitle = items.some((i) => !i.title.trim());

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setShowErrors(true);
    setSaveError('');
    if (tooFew || hasBlankTitle) return;
    setSaving(true);
    try {
      const clean = items.map((i) => ({
        ...i,
        title: i.title.trim(),
        link: i.link?.trim() || undefined,
        note: i.note?.trim() || undefined,
      }));
      const res = await api.saveWishlist(id, clean);
      setItems(clean);
      setSavedSnap(JSON.stringify(clean));
      setOverBudget(res.overBudget);
      setSaved(true);
    } catch (err) {
      setSaveError(errText(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Page title="Your wishlist"><Loading label="Loading your wishlist" /></Page>;
  if (loadError || !group) {
    return (
      <Page title="Your wishlist">
        <Notice tone="error">{loadError || 'We could not find this group.'}</Notice>
        <div className="mt-4"><Button variant="secondary" onClick={() => void load()}>Try again</Button></div>
      </Page>
    );
  }

  const cur = group.currency;
  const warned = items.filter((i) => overBudget.includes(i.id));

  return (
    <Page
      title="Your wishlist"
      lead={<>Add 3 to 10 things you would enjoy for {group.name}. Only you and the person who draws you will see this list.</>}
    >
      <div className="space-y-8">
        <Card>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-[14px] text-muted">Edit until</dt>
              <dd className="text-[17px] font-medium">{dateText(group.wishlistDeadline)}</dd>
            </div>
            <div>
              <dt className="text-[14px] text-muted">Group budget</dt>
              <dd className="text-[17px] font-medium">{money(group.budgetMin, cur)} to {money(group.budgetMax, cur)}</dd>
            </div>
          </dl>
        </Card>

        <form onSubmit={save} noValidate aria-label="Wishlist editor" className="space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[24px]">Items</h2>
            <p className="text-[15px] text-muted" aria-live="polite">
              {items.length} of 3 to 10 items
            </p>
          </div>

          {items.length === 0 && (
            <Empty title="Your list is empty">Add an item below, or pick one from the product finder.</Empty>
          )}

          <ol className="space-y-4">
            {items.map((it, i) => {
              const over = warned.some((w) => w.id === it.id);
              const titleError = showErrors && !it.title.trim() ? 'Give this item a title.' : undefined;
              return (
                <li key={it.id}>
                  <Card className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <h3 className="text-[17px] font-semibold">Item {i + 1}</h3>
                      <div className="flex flex-wrap gap-1">
                        <Button type="button" variant="ghost" aria-label={`Move item ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>Up</Button>
                        <Button type="button" variant="ghost" aria-label={`Move item ${i + 1} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)}>Down</Button>
                        <Button type="button" variant="ghost" aria-label={`Remove item ${i + 1}`} onClick={() => remove(it.id)}>Remove</Button>
                      </div>
                    </div>
                    <Field label="Title" value={it.title} error={titleError} maxLength={120}
                      onChange={(e) => update(it.id, { title: e.target.value })} />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Link (optional)" type="url" inputMode="url" value={it.link ?? ''}
                        onChange={(e) => update(it.id, { link: e.target.value })} />
                      <Field label={`Price in ${cur} (optional)`} type="number" inputMode="decimal" min={0} step="any"
                        value={it.price ?? ''}
                        onChange={(e) => update(it.id, { price: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} />
                    </div>
                    <Field label="Note (optional)" multiline value={it.note ?? ''} maxLength={300}
                      onChange={(e) => update(it.id, { note: e.target.value })} />
                    {over && (
                      <Notice>
                        {it.title.trim() || `Item ${i + 1}`} costs more than the group maximum of {money(group.budgetMax, cur)}. Your {wordingFor(group.occasion).short} may choose something cheaper.
                      </Notice>
                    )}
                  </Card>
                </li>
              );
            })}
          </ol>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" onClick={addBlank} disabled={full}>Add an item</Button>
            {full && <p className="text-[14px] text-muted">You have reached the limit of {LIMITS.wishlistMax} items.</p>}
          </div>

          {showErrors && tooFew && (
            <Notice tone="error">Add at least {LIMITS.wishlistMin} items with a title before saving. You have {filled.length}.</Notice>
          )}
          {saveError && <Notice tone="error">{saveError}</Notice>}
          {dirty && (
            <div role="status">
              <Notice>You have unsaved changes. Save wishlist to keep them.</Notice>
            </div>
          )}
          {saved && !dirty && <Notice tone="ok">Your wishlist is saved.</Notice>}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" busy={saving}>Save wishlist</Button>
            <Link className="text-accent" to={`/groups/${id}`}>Back to group</Link>
          </div>
        </form>

        <Finder group={group} full={full} onAdd={addProduct} />
      </div>
    </Page>
  );
}

function Finder({ group, full, onAdd }: { group: GroupDetail; full: boolean; onAdd: (p: Product) => void }) {
  const api = useApi();
  const [query, setQuery] = useState('');
  const [maxPrice, setMaxPrice] = useState(String(group.budgetMax));
  const [results, setResults] = useState<Product[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState('');

  const search = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setAdded('');
    try {
      const mp = maxPrice.trim() === '' ? undefined : Number(maxPrice);
      setResults(await api.searchProducts(query.trim(), mp !== undefined && Number.isFinite(mp) ? mp : undefined));
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="finder-h" className="space-y-5">
      <div>
        <h2 id="finder-h" className="text-[24px]">Product finder</h2>
        <p className="mt-1 text-muted">Search for ideas and add one to your list with a single tap.</p>
      </div>
      <form onSubmit={search} role="search" className="grid gap-4 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
        <Field label="Search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Field label={`Highest price in ${group.currency}`} type="number" inputMode="decimal" min={0} step="any"
          value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
        <Button type="submit" busy={busy}>Search</Button>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
      {added && <Notice tone="ok">{added}</Notice>}
      {busy && <Loading label="Searching" />}
      {!busy && results && results.length === 0 && (
        <Empty title="Nothing found">Try another word or a higher price.</Empty>
      )}
      {!busy && results && results.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2">
          {results.map((p) => (
            <li key={p.id}>
              <Card className="flex h-full flex-col gap-3">
                <p className="text-[17px] font-semibold">{p.title}</p>
                <p className="text-[15px]">{money(p.price, p.currency)}</p>
                {p.sample && <p className="text-[14px] text-muted">Sample data</p>}
                <div className="mt-auto">
                  <Button type="button" variant="secondary" disabled={full}
                    aria-label={`Add to wishlist: ${p.title}`}
                    onClick={() => { onAdd(p); setAdded(`Added ${p.title} to your wishlist.`); }}>
                    Add to wishlist
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {full && <p className="text-[14px] text-muted">Your list is full. Remove an item to add another.</p>}
    </section>
  );
}
