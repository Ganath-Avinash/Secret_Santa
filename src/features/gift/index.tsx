import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Field, Loading, Notice, Page } from '../../components';
import { useApi } from '../../app/session';
import type { GiftStatus, GiftView, ReceivedGiftView } from '../../domain/types';
import { InPersonNotice, useGroupInfo } from './occasion';
import type { Wording } from './occasion';

const MAX_PROOF_BYTES = 2 * 1024 * 1024;

const STATUS_TEXT: Record<GiftStatus, string> = {
  not_started: 'Not started',
  purchased: 'Purchased',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

function errText(e: unknown): string {
  return e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.';
}

function fmt(iso?: string) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { dateStyle: 'long' });
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('We could not read that file.'));
    r.readAsDataURL(file);
  });
}

const INPUT = 'min-h-11 w-full rounded-xl border border-line bg-bg px-4 py-3 text-[17px] text-fg placeholder:text-muted/70 focus:border-accent';

type Msg = { tone: 'ok' | 'error'; text: string } | null;

function Result({ msg }: { msg: Msg }) {
  return <div aria-live="polite">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>;
}

function PurchaseForm({ id, gift, onDone }: { id: string; gift: GiftView; onDone: (g: GiftView, text: string) => void }) {
  const api = useApi();
  const today = new Date().toISOString().slice(0, 10);
  const [purchasedAt, setPurchasedAt] = useState(gift.purchasedAt?.slice(0, 10) ?? today);
  const [expectedBy, setExpectedBy] = useState(gift.expectedBy?.slice(0, 10) ?? '');
  const [proof, setProof] = useState<string | undefined>();
  const [proofErr, setProofErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const editing = gift.status === 'purchased';

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    setProofErr('');
    if (!f) return;
    if (!f.type.startsWith('image/')) { setProofErr('Please choose an image file, such as a screenshot.'); return; }
    if (f.size > MAX_PROOF_BYTES) { setProofErr('That image is larger than 2 MB. Please choose a smaller one.'); return; }
    try { setProof(await readAsDataUrl(f)); } catch (x) { setProofErr(errText(x)); }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (!purchasedAt) { setMsg({ tone: 'error', text: 'Please enter the order date.' }); return; }
    if (expectedBy && expectedBy < purchasedAt) { setMsg({ tone: 'error', text: 'The expected delivery date cannot be before the order date.' }); return; }
    setBusy(true);
    try {
      const g = await api.savePurchase(id, { purchasedAt, expectedBy: expectedBy || undefined, proofDataUrl: proof });
      onDone(g, 'Saved. Your gift is marked as purchased.');
    } catch (x) {
      setMsg({ tone: 'error', text: errText(x) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" aria-label="Purchase details">
      <h2 className="text-[22px]">{editing ? 'Update purchase details' : 'Mark as purchased'}</h2>
      <Field className={INPUT} label="Order date" type="date" required value={purchasedAt} onChange={(e) => setPurchasedAt(e.target.value)} />
      <Field className={INPUT} label="Expected delivery date (optional)" type="date" value={expectedBy} min={purchasedAt || undefined} onChange={(e) => setExpectedBy(e.target.value)} />
      <div className="space-y-1.5">
        <p id="proof-l" className="block text-[15px] font-medium">Screenshot of your order (optional)</p>
        <div className="relative inline-block">
          <input id="proof" type="file" accept="image/*" onChange={pick} aria-labelledby="proof-l" aria-describedby="proof-h"
            className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0" />
          <label htmlFor="proof" className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full bg-surface px-5 text-[15px] font-medium text-fg transition hover:bg-line/60 peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2">
            Choose file
          </label>
        </div>
        <p id="proof-h" className="text-[14px] text-muted">Only the person you give to can see it. The organiser never can. Image files up to 2 MB.</p>
        {proofErr && <p role="alert" className="text-[14px] text-danger">{proofErr}</p>}
        {proof && (
          <div className="space-y-2">
            <img src={proof} alt="Preview of your order screenshot" className="max-h-60 rounded-2xl border border-line" />
            <Button type="button" variant="secondary" onClick={() => setProof(undefined)}>Remove screenshot</Button>
          </div>
        )}
      </div>
      <Button type="submit" busy={busy}>{editing ? 'Save changes' : 'Mark as purchased'}</Button>
      <Result msg={msg} />
    </form>
  );
}

function CancelFlow({ id, onDone, w }: { id: string; onDone: (g: GiftView, text: string) => void; w: Wording }) {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  if (!open) return <Button variant="secondary" onClick={() => setOpen(true)}>Cancel this order</Button>;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!message.trim()) { setMsg({ tone: 'error', text: 'Please write a short message to the receiver.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const g = await api.cancelOrder(id, { message: message.trim(), revealIdentity: reveal });
      onDone(g, `Your order is cancelled and your message was sent. You are still their ${w.giver}, so you can send a new gift.`);
    } catch (x) {
      setMsg({ tone: 'error', text: errText(x) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" aria-label="Cancel this order">
      <h3 className="text-[19px] font-semibold">Cancel this order</h3>
      <Field className={INPUT} label="Your apology to the receiver" multiline required value={message} onChange={(e) => setMessage(e.target.value)} />
      <div className="space-y-1">
        <label className="flex min-h-11 items-start gap-3 text-[16px]">
          <input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} className="mt-1 h-5 w-5" aria-describedby="reveal-h" />
          <span>Show my name to the receiver in this message</span>
        </label>
        <p id="reveal-h" className="text-[14px] text-muted">
          {reveal
            ? 'The receiver will see your name next to this apology, and Nobody else will see it. The receiver sees this message on their Gift page. If your name is shown, they can thank or contact you outside the app. There is no way to reply here.'
            : 'The receiver will see your apology on their Gift page, but not your name. The organiser only sees that an order was cancelled.'}
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="danger" busy={busy}>Cancel order and send message</Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Keep my order</Button>
      </div>
      <Result msg={msg} />
    </form>
  );
}

function LeaveFlow({ id, w }: { id: string; w: Wording }) {
  const api = useApi();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  async function leave() {
    setBusy(true); setMsg(null);
    try {
      await api.leaveAfterDraw(id);
      setMsg({ tone: 'ok', text: 'Done. You are no longer taking part, and the group was updated.' });
      setConfirm(false);
    } catch (x) {
      setMsg({ tone: 'error', text: errText(x) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-3">
      <h2 className="text-[22px]">Need to step out?</h2>
      <p className="text-muted">
        If you step out, the group is rearranged so everyone still has a {w.giver}. The person you were giving to is only told that their
        {w.giver} was updated. They are not told who the old {w.short} was.
      </p>
      {!confirm
        ? <Button variant="secondary" onClick={() => setConfirm(true)}>I can no longer take part</Button>
        : (
          <div className="flex flex-wrap gap-3" role="group" aria-label="Confirm leaving">
            <Button variant="danger" busy={busy} onClick={() => void leave()}>Yes, I am leaving</Button>
            <Button variant="ghost" onClick={() => setConfirm(false)}>Stay in</Button>
          </div>
        )}
      <Result msg={msg} />
    </Card>
  );
}

function ReceiverSection({ id, w }: { id: string; w: Wording }) {
  const api = useApi();
  const [g, setG] = useState<ReceivedGiftView | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  const load = useCallback(async () => {
    try { setG(await api.getReceivedGift(id)); setErr(''); } catch (e) { setErr(errText(e)); }
  }, [api, id]);
  useEffect(() => { void load(); }, [load]);

  async function confirmIt() {
    setBusy(true); setMsg(null);
    try {
      await api.confirmDelivery(id);
      setMsg({ tone: 'ok', text: 'Thanks. Your gift is marked as received. You can now say thank you in Messages.' });
      await load();
    } catch (x) {
      setMsg({ tone: 'error', text: errText(x) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="recv-h" className="space-y-4">
      <h2 id="recv-h" className="text-[28px]">The gift coming to you</h2>
      {!g && !err && <Loading label="Loading" />}
      {err && <Notice tone="error">{err}</Notice>}
      {g && (
        <Card className="space-y-4">
          {g.cancelApology && (
            <div className="space-y-2 rounded-2xl bg-bg p-4">
              <p className="font-semibold">A message about a cancelled order</p>
              <p className="whitespace-pre-wrap break-words">{g.cancelApology.message}</p>
              {g.cancelApology.santaName && <p className="text-muted">From {g.cancelApology.santaName}</p>}
            </div>
          )}
          {g.status === 'not_started' && !g.cancelApology && <p className="text-muted">Your {w.giver} has not marked a purchase yet. Nothing to do for now.</p>}
          {g.status === 'cancelled' && <p>The order was cancelled. Your {w.giver} may send a new gift.</p>}
          {g.status === 'purchased' && <p>Your gift is on its way.{g.expectedBy ? ` Expected by ${fmt(g.expectedBy)}.` : ''}</p>}
          {g.status === 'delivered' && <p>You marked this gift as received.</p>}
          {g.proofDataUrl && (
            <figure className="space-y-2">
              <img src={g.proofDataUrl} alt={`Order screenshot shared by your ${w.giver}`} className="max-h-72 rounded-2xl border border-line" />
              <figcaption className="text-[14px] text-muted">Shared by your {w.giver}. Only you can see this.</figcaption>
            </figure>
          )}
          {g.status === 'purchased' && <Button busy={busy} onClick={() => void confirmIt()}>I received it</Button>}
          <Result msg={msg} />
        </Card>
      )}
    </section>
  );
}

export default function Gift() {
  const { id = '' } = useParams();
  const api = useApi();
  const { ready, w, inPerson } = useGroupInfo(id);
  const [gift, setGift] = useState<GiftView | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState<Msg>(null);

  const load = useCallback(async () => {
    try { setGift(await api.getGift(id)); setErr(''); } catch (e) { setErr(errText(e)); }
  }, [api, id]);
  useEffect(() => { void load(); }, [load]);

  const done = (g: GiftView, text: string) => { setGift(g); setMsg({ tone: 'ok', text }); };

  if (!ready) return <Page title="Your gift"><Loading label="Loading your gift" /></Page>;
  if (inPerson) return <InPersonNotice id={id} title="Your gift" />;

  return (
    <Page title="Your gift" lead="Track the gift you are giving, and see the one coming to you.">
      <div className="space-y-12">
        <section aria-labelledby="giver-h" className="space-y-4">
          <h2 id="giver-h" className="text-[28px]">The gift you are giving</h2>
          {!gift && !err && <Loading label="Loading your gift" />}
          {err && (
            <div className="space-y-3">
              <Notice tone="error">{err}</Notice>
              <Button variant="secondary" onClick={() => void load()}>Try again</Button>
            </div>
          )}
          {gift && (
            <>
              <Card className="space-y-2">
                <p className="text-[15px] text-muted">Status</p>
                <p className="text-[22px] font-semibold" data-testid="gift-status">{STATUS_TEXT[gift.status]}</p>
                {gift.purchasedAt && <p className="text-muted">Ordered on {fmt(gift.purchasedAt)}</p>}
                {gift.expectedBy && <p className="text-muted">Expected by {fmt(gift.expectedBy)}</p>}
                {gift.status === 'purchased' && <p className="text-muted">{gift.hasProof ? 'Your screenshot is shared with the receiver only.' : 'No screenshot added.'}</p>}
                <div aria-live="polite">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>
              </Card>
              {gift.status !== 'delivered' && (
                <Card className="space-y-6">
                  <PurchaseForm key={gift.status + (gift.purchasedAt ?? '')} id={id} gift={gift} onDone={done} />
                  {gift.status === 'purchased' && <CancelFlow id={id} onDone={done} w={w} />}
                </Card>
              )}
              {gift.status !== 'delivered' && <LeaveFlow id={id} w={w} />}
            </>
          )}
        </section>
        <ReceiverSection id={id} w={w} />
      </div>
    </Page>
  );
}
