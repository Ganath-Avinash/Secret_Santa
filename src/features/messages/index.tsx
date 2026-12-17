import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, Empty, Field, Loading, Notice, Page } from '../../components';
import { useApi } from '../../app/session';
import { LIMITS } from '../../domain/types';
import { InPersonNotice, useGroupInfo } from '../gift/occasion';
import type { Wording } from '../gift/occasion';
import type { MessageItem } from '../../domain/types';

const INPUT = 'min-h-11 w-full rounded-xl border border-line bg-bg px-4 py-3 text-[17px] text-fg placeholder:text-muted/70 focus:border-accent';

type Tab = 'to' | 'from';


function errText(e: unknown): string {
  return e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.';
}

/** Messages the caller wrote as Santa, plus replies from their receiver. */
const inToThread = (m: MessageItem) => (m.direction === 'fromSanta' && m.mine) || (m.direction === 'fromReceiver' && !m.mine);
/** Messages the caller got from their Santa, plus their own replies. */
const inFromThread = (m: MessageItem) => !inToThread(m);

function when(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function Bubble({ m, onReport, reported }: { m: MessageItem; onReport?: (id: string) => void; reported: boolean }) {
  return (
    <li className={`flex flex-col ${m.mine ? 'items-end' : 'items-start'}`}>
      <div className={`max-w-[85%] rounded-3xl px-4 py-3 ${m.mine ? 'bg-accent text-accent-ink' : 'bg-bg text-fg'}`}>
        <p className="whitespace-pre-wrap break-words text-[16px]">{m.body}</p>
      </div>
      <div className="mt-1 flex items-center gap-3 text-[13px] text-muted">
        <span>{m.mine ? 'You' : 'Anonymous'}{when(m.createdAt) ? `, ${when(m.createdAt)}` : ''}</span>
        {!m.mine && onReport && (
          reported
            ? <span>Reported</span>
            : <button type="button" onClick={() => onReport(m.id)} className="min-h-11 px-2 underline" aria-label={`Report message: ${m.body.slice(0, 40)}`}>Report</button>
        )}
      </div>
    </li>
  );
}

function Thread({ items, onReport, reported, w }: { items: MessageItem[]; onReport?: (id: string) => void; reported: Set<string>; w: Wording }) {
  const open = items.filter((m) => !m.closed);
  const closed = items.filter((m) => m.closed);
  return (
    <div className="space-y-6">
      {closed.length > 0 && (
        <section aria-label="Closed conversation" className="space-y-3 opacity-80">
          <p className="rounded-2xl bg-bg px-4 py-3 text-[15px] text-muted">This conversation was closed because your {w.short} changed. You can read it, but not reply.</p>
          <ul className="space-y-3">
            {closed.map((m) => <Bubble key={m.id} m={m} reported={reported.has(m.id)} />)}
          </ul>
        </section>
      )}
      {open.length > 0 && (
        <ul className="space-y-3">
          {open.map((m) => <Bubble key={m.id} m={m} onReport={onReport} reported={reported.has(m.id)} />)}
        </ul>
      )}
    </div>
  );
}

function Composer({ label, send, placeholder }: { label: string; send: (body: string) => Promise<void>; placeholder?: string }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const trimmed = text.trim();
  const left = LIMITS.messageMax - text.length;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!trimmed || busy) return;
    setBusy(true); setErr(''); setOk('');
    try {
      await send(trimmed);
      setText('');
      setOk('Sent. Your name is not shown.');
    } catch (x) {
      setErr(errText(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field
        className={INPUT}
        label={label}
        multiline
        value={text}
        maxLength={LIMITS.messageMax}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        hint={<span aria-live="polite">{text.length} of {LIMITS.messageMax} characters. {left} left.</span>}
      />
      <Button type="submit" busy={busy} disabled={!trimmed}>Send message</Button>
      <div aria-live="polite">
        {ok && <Notice tone="ok">{ok}</Notice>}
      </div>
      {err && <Notice tone="error">{err}</Notice>}
    </form>
  );
}

export default function Messages() {
  const { id = '' } = useParams();
  const api = useApi();
  const { ready, w, inPerson } = useGroupInfo(id);
  const [tab, setTab] = useState<Tab>('to');
  const [items, setItems] = useState<MessageItem[] | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [reported, setReported] = useState<Set<string>>(new Set());
  const [reportErr, setReportErr] = useState('');
  const [nudge, setNudge] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [nudgeBusy, setNudgeBusy] = useState(false);
  const [delivered, setDelivered] = useState(false);
  const [thanked, setThanked] = useState(false);
  const [thanksText, setThanksText] = useState('');
  const [thanksBusy, setThanksBusy] = useState(false);
  const [thanksMsg, setThanksMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await api.listMessages(id));
      setLoadErr('');
    } catch (e) {
      setLoadErr(errText(e));
    }
  }, [api, id]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let live = true;
    api.getReceivedGift(id).then((g) => { if (live) setDelivered(g.status === 'delivered'); }).catch(() => {});
    return () => { live = false; };
  }, [api, id]);

  async function report(messageId: string) {
    setReportErr('');
    try {
      await api.reportMessage(id, messageId);
      setReported((s) => new Set(s).add(messageId));
    } catch (e) {
      setReportErr(errText(e));
    }
  }

  async function sendNudge() {
    setNudgeBusy(true); setNudge(null);
    try {
      await api.sendNudge(id);
      setNudge({ tone: 'ok', text: 'Nudge sent. They will not see who sent it.' });
    } catch (e) {
      setNudge({ tone: 'error', text: errText(e) });
    } finally {
      setNudgeBusy(false);
    }
  }

  async function sayThanks(e: React.FormEvent) {
    e.preventDefault();
    const body = thanksText.trim();
    if (!body) return;
    setThanksBusy(true); setThanksMsg(null);
    try {
      await api.thankYou(id, body);
      setThanked(true);
      setThanksMsg({ tone: 'ok', text: `Thank you sent. Your ${w.short} stays anonymous.` });
    } catch (x) {
      setThanksMsg({ tone: 'error', text: errText(x) });
    } finally {
      setThanksBusy(false);
    }
  }

  if (!ready) return <Page title="Messages"><Loading label="Loading messages" /></Page>;
  if (inPerson) return <InPersonNotice id={id} title="Messages" />;

  const toItems = (items ?? []).filter(inToThread);
  const fromItems = (items ?? []).filter(inFromThread);
  const canReply = fromItems.some((m) => !m.closed && !m.mine);
  const tabs: Array<[Tab, string]> = [['to', 'To the person you give to'], ['from', `From your ${w.giver}`]];

  return (
    <Page title="Messages" lead="Talk without names. The app passes each message along, so nobody sees who wrote it.">
      <div role="tablist" aria-label="Message threads" className="mb-6 flex flex-wrap gap-2">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            type="button"
            id={`tab-${key}`}
            aria-selected={tab === key}
            aria-controls={`panel-${key}`}
            onClick={() => setTab(key)}
            className={`min-h-11 rounded-full px-5 text-[15px] font-medium transition ${tab === key ? 'bg-accent text-accent-ink' : 'bg-surface text-fg hover:bg-line/60'}`}
          >{label}</button>
        ))}
      </div>

      {items === null && !loadErr && <Loading label="Loading messages" />}
      {loadErr && (
        <div className="space-y-3">
          <Notice tone="error">{loadErr}</Notice>
          <Button variant="secondary" onClick={() => void load()}>Try again</Button>
        </div>
      )}
      {reportErr && <div className="mb-4"><Notice tone="error">{reportErr}</Notice></div>}

      {items !== null && tab === 'to' && (
        <section role="tabpanel" id="panel-to" aria-labelledby="tab-to" className="space-y-6">
          <Card className="space-y-4">
            <h2 className="text-[22px]">You write as their {w.giver}</h2>
            {toItems.length === 0
              ? <Empty title="No messages yet">Say hello, or ask a question. They will see it as "From your {w.giver}".</Empty>
              : <Thread items={toItems} onReport={report} reported={reported} w={w} />}
            <Composer
              label="Your message"
              placeholder="Keep it kind and short"
              send={async (body) => { await api.sendMessage(id, body, 'santa'); await load(); }}
            />
          </Card>
          <Card className="space-y-3">
            <h2 className="text-[22px]">Nudge about their wishlist</h2>
            <p className="text-muted">Sends a short reminder to finish their wishlist. They will not see who sent it.</p>
            <Button variant="secondary" busy={nudgeBusy} onClick={() => void sendNudge()}>Nudge about their wishlist</Button>
            <div aria-live="polite">
              {nudge && <Notice tone={nudge.tone}>{nudge.text}</Notice>}
            </div>
          </Card>
        </section>
      )}

      {items !== null && tab === 'from' && (
        <section role="tabpanel" id="panel-from" aria-labelledby="tab-from" className="space-y-6">
          <Card className="space-y-4">
            <h2 className="text-[22px]">Messages from your {w.giver}</h2>
            {fromItems.length === 0
              ? <Empty title="Nothing yet">When your {w.giver} writes, it will show up here. You will not see their name.</Empty>
              : <Thread items={fromItems} onReport={report} reported={reported} w={w} />}
            {canReply
              ? <Composer label="Your reply" send={async (body) => { await api.sendMessage(id, body, 'receiver'); await load(); }} />
              : fromItems.length > 0 && <p className="text-muted">There is nothing open to reply to.</p>}
          </Card>
          <Card className="space-y-3">
            <h2 className="text-[22px]">Say thank you</h2>
            <p className="text-muted">You can send one thank you after your gift has arrived. Your {w.short} will not learn who you thanked them as.</p>
            {thanked ? null : delivered ? (
              <form onSubmit={sayThanks} className="space-y-3">
                <Field
                  className={INPUT}
                  label="Your thank you"
                  multiline
                  value={thanksText}
                  maxLength={LIMITS.messageMax}
                  onChange={(e) => setThanksText(e.target.value)}
                  hint={`${thanksText.length} of ${LIMITS.messageMax} characters`}
                />
                <Button type="submit" busy={thanksBusy} disabled={!thanksText.trim()}>Say thank you</Button>
              </form>
            ) : (
              <>
                <Button type="button" disabled>Say thank you</Button>
                <p className="text-[14px] text-muted">This opens once you confirm that your gift arrived.</p>
              </>
            )}
            <div aria-live="polite">
              {thanksMsg && <Notice tone={thanksMsg.tone}>{thanksMsg.text}</Notice>}
            </div>
          </Card>
        </section>
      )}
    </Page>
  );
}
