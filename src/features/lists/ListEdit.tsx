import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApi } from '../../app/session';
import { Button, Card, Empty, Field, Loading, Notice, Page } from '../../components';
import { PERSONAL_LIST_MAX_ITEMS, WISH_THEMES } from '../../domain/types';
import type { Product, WishItem, WishTheme, WishVisibility } from '../../domain/types';
import { errText, money, newId, Select } from './shared';

const blank = (): WishItem => ({ id: newId(), title: '' });
type Draft = { title: string; theme: WishTheme; visibility: WishVisibility; items: WishItem[] };
const empty: Draft = { title: '', theme: 'general', visibility: 'private', items: [] };

export default function ListEdit() {
  const api = useApi();
  const navigate = useNavigate();
  const { id } = useParams();
  const [draft, setDraft] = useState<Draft>(empty);
  const [snap, setSnap] = useState(JSON.stringify(empty));
  const [loading, setLoading] = useState(!!id);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setLoadError('');
    try {
      const l = (await api.listMyWishlists()).find((x) => x.id === id);
      if (!l) throw new Error('We could not find this list.');
      const d = { title: l.title, theme: l.theme, visibility: l.visibility, items: l.items };
      setDraft(d);
      setSnap(JSON.stringify(d));
    } catch (e) {
      setLoadError(errText(e));
    } finally {
      setLoading(false);
    }
  }, [api, id]);
  useEffect(() => { void load(); }, [load]);

  const dirty = JSON.stringify(draft) !== snap;
  useEffect(() => {
    if (!dirty) return;
    const warn = (ev: BeforeUnloadEvent) => { ev.preventDefault(); ev.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const patch = (p: Partial<Draft>) => { setDraft((d) => ({ ...d, ...p })); setSaved(false); };
  const { items } = draft;
  const update = (itemId: string, p: Partial<WishItem>) => patch({ items: items.map((it) => (it.id === itemId ? { ...it, ...p } : it)) });
  const move = (i: number, dir: -1 | 1) => {
    const to = i + dir;
    if (to < 0 || to >= items.length) return;
    const next = items.slice();
    [next[i], next[to]] = [next[to], next[i]];
    patch({ items: next });
  };
  const full = items.length >= PERSONAL_LIST_MAX_ITEMS;
  const addBlank = () => { if (!full) patch({ items: [...items, blank()] }); };
  const addProduct = (p: Product) => {
    if (!full) patch({ items: [...items, { id: newId(), title: p.title, price: p.price, ...(p.url ? { link: p.url } : {}) }] });
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setShowErrors(true);
    setSaveError('');
    if (!draft.title.trim() || items.some((i) => !i.title.trim())) return;
    setSaving(true);
    try {
      const clean = items.map((i) => ({ ...i, title: i.title.trim(), link: i.link?.trim() || undefined, note: i.note?.trim() || undefined }));
      const res = await api.saveMyWishlist({ ...(id ? { id } : {}), title: draft.title.trim(), theme: draft.theme, visibility: draft.visibility, items: clean });
      const d = { title: res.title, theme: res.theme, visibility: res.visibility, items: res.items };
      setDraft(d);
      setSnap(JSON.stringify(d));
      setSaved(true);
      if (!id) navigate(`/lists/${res.id}`, { replace: true });
    } catch (err) {
      setSaveError(errText(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!id) return;
    try {
      await api.deleteMyWishlist(id);
      setSnap(JSON.stringify(draft));
      navigate('/lists', { replace: true });
    } catch (err) {
      setSaveError(errText(err));
      setConfirmDelete(false);
    }
  };

  const heading = id ? 'Edit list' : 'New list';
  if (loading) return <Page title={heading}><Loading label="Loading your list" /></Page>;
  if (loadError) {
    return (
      <Page title={heading}>
        <Notice tone="error">{loadError}</Notice>
        <div className="mt-4 flex gap-3"><Button variant="secondary" onClick={() => void load()}>Try again</Button><Link className="inline-flex min-h-11 items-center text-accent" to="/lists">Back to my lists</Link></div>
      </Page>
    );
  }

  return (
    <Page title={heading}>
      <div className="space-y-8">
        <form onSubmit={save} noValidate aria-label="List editor" className="space-y-5">
          <Field label="Title" value={draft.title} maxLength={80} onChange={(e) => patch({ title: e.target.value })}
            error={showErrors && !draft.title.trim() ? 'Give your list a title.' : undefined} />
          <Select label="Theme" value={draft.theme} onChange={(e) => patch({ theme: e.target.value as WishTheme })}>
            {WISH_THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </Select>
          <Select label="Who can see it" value={draft.visibility} onChange={(e) => patch({ visibility: e.target.value as WishVisibility })}>
            <option value="private">Private</option>
            <option value="link">Anyone with the link</option>
          </Select>

          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[24px]">Items</h2>
            <p className="text-[15px] text-muted" aria-live="polite">{items.length} of {PERSONAL_LIST_MAX_ITEMS} items</p>
          </div>
          {items.length === 0 && <Empty title="This list is empty">Add an item, or pick one from the product finder.</Empty>}
          <ol className="space-y-4">
            {items.map((it, i) => (
              <li key={it.id}>
                <Card className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <h3 className="text-[17px] font-semibold">Item {i + 1}</h3>
                    <div className="flex flex-wrap gap-1">
                      <Button type="button" variant="ghost" aria-label={`Move item ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>Up</Button>
                      <Button type="button" variant="ghost" aria-label={`Move item ${i + 1} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)}>Down</Button>
                      <Button type="button" variant="ghost" aria-label={`Remove item ${i + 1}`} onClick={() => patch({ items: items.filter((x) => x.id !== it.id) })}>Remove</Button>
                    </div>
                  </div>
                  <Field label="Item title" value={it.title} maxLength={120} onChange={(e) => update(it.id, { title: e.target.value })}
                    error={showErrors && !it.title.trim() ? 'Give this item a title.' : undefined} />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Link (optional)" type="url" inputMode="url" value={it.link ?? ''} onChange={(e) => update(it.id, { link: e.target.value })} />
                    <Field label="Price (optional)" type="number" inputMode="decimal" min={0} step="any" value={it.price ?? ''}
                      onChange={(e) => update(it.id, { price: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} />
                  </div>
                  <Field label="Note (optional)" multiline value={it.note ?? ''} maxLength={300} onChange={(e) => update(it.id, { note: e.target.value })} />
                </Card>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" onClick={addBlank} disabled={full}>Add an item</Button>
            {full && <p className="text-[14px] text-muted">You have reached the limit of {PERSONAL_LIST_MAX_ITEMS} items.</p>}
          </div>

          {saveError && <Notice tone="error">{saveError}</Notice>}
          <div role="status">{dirty && <Notice>You have unsaved changes. Save list to keep them.</Notice>}</div>
          {saved && !dirty && <Notice tone="ok">Your list is saved.</Notice>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" busy={saving}>Save list</Button>
            <Link className="inline-flex min-h-11 items-center text-accent" to="/lists">Back to my lists</Link>
          </div>
        </form>

        <Finder full={full} onAdd={addProduct} />

        {id && (
          <section aria-labelledby="del-h" className="space-y-3">
            <h2 id="del-h" className="text-[24px]">Delete this list</h2>
            {!confirmDelete ? (
              <Button type="button" variant="secondary" onClick={() => setConfirmDelete(true)}>Delete list</Button>
            ) : (
              <div role="alertdialog" aria-label="Confirm delete" className="space-y-3 rounded-3xl bg-surface p-6">
                <p>Delete this list for good? People who follow it will lose it too.</p>
                <div className="flex gap-3">
                  <Button type="button" variant="danger" onClick={() => void remove()}>Yes, delete list</Button>
                  <Button type="button" variant="secondary" onClick={() => setConfirmDelete(false)}>Keep list</Button>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </Page>
  );
}

function Finder({ full, onAdd }: { full: boolean; onAdd: (p: Product) => void }) {
  const api = useApi();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Product[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState('');

  const search = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setAdded('');
    try { setResults(await api.searchProducts(query.trim())); } catch (err) { setError(errText(err)); } finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="finder-h" className="space-y-5">
      <div>
        <h2 id="finder-h" className="text-[24px]">Product finder</h2>
        <p className="mt-1 text-muted">Search for ideas and add one to your list.</p>
      </div>
      <form onSubmit={search} role="search" className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field label="Search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Button type="submit" busy={busy}>Search</Button>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
      <div aria-live="polite">{added && <Notice tone="ok">{added}</Notice>}</div>
      {busy && <Loading label="Searching" />}
      {!busy && results && results.length === 0 && <Empty title="Nothing found">Try another word.</Empty>}
      {!busy && results && results.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2">
          {results.map((p) => (
            <li key={p.id}>
              <Card className="flex h-full flex-col gap-3">
                <p className="text-[17px] font-semibold">{p.title}</p>
                <p className="text-[15px]">{money(p.price, p.currency)}</p>
                {p.sample && <p className="text-[14px] text-muted">Sample data</p>}
                <div className="mt-auto">
                  <Button type="button" variant="secondary" disabled={full} aria-label={`Add to list: ${p.title}`}
                    onClick={() => { onAdd(p); setAdded(`Added ${p.title} to your list.`); }}>Add to list</Button>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
