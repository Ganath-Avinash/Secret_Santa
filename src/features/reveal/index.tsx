import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApi } from '../../app/session';
import { Button, Card, Empty, Loading, Notice, Page } from '../../components';
import type { GroupDetail, Reveal as RevealData } from '../../domain/types';
import { InPersonNotice, wordingFor } from '../gift/occasion';

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.');
function dateText(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}
function safeHref(link?: string) {
  if (!link) return undefined;
  try {
    const u = new URL(link);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/* One short, transform and opacity only animation. Off for reduced motion. */
const css = `
@keyframes rv-lift { from { opacity: 0; transform: translateY(24px) scale(.97); } to { opacity: 1; transform: none; } }
@keyframes rv-name { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
.rv-card { animation: rv-lift 700ms cubic-bezier(.2,.8,.2,1) both; }
.rv-name { animation: rv-name 500ms 250ms ease-out both; }
@media (prefers-reduced-motion: reduce) { .rv-card, .rv-name { animation: none; } }
`;

export default function RevealScreen() {
  const api = useApi();
  const { id = '' } = useParams();
  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [reveal, setReveal] = useState<RevealData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const g = await api.getGroup(id);
      setGroup(g);
      setReveal(g.exchangeType === 'white-elephant' ? null : await api.getReveal(id));
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, [api, id]);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <Page title="Your reveal"><Loading label="Loading" /></Page>;
  if (error) {
    return (
      <Page title="Your reveal">
        <Notice tone="error">{error}</Notice>
        <div className="mt-4"><Button variant="secondary" onClick={() => void load()}>Try again</Button></div>
      </Page>
    );
  }
  if (group?.exchangeType === 'white-elephant') return <InPersonNotice id={id} title="Your reveal" />;
  if (!reveal) {
    return (
      <Page title="Your reveal" narrow>
        <Empty title="The draw has not happened yet">
          {group ? <>The draw is on {dateText(group.drawDate)}. Check back after that.</> : 'Check back after the draw.'}
        </Empty>
        <p className="mt-6 text-center"><Link className="text-accent" to={`/groups/${id}`}>Back to group</Link></p>
      </Page>
    );
  }

  return (
    <Page narrow>
      <style>{css}</style>
      <div className="space-y-8">
        <Card className="rv-card text-center">
          <p className="text-[15px] text-muted">You are the {wordingFor(group?.occasion).giver} for</p>
          <h1 className="rv-name mt-2 text-[34px] sm:text-[44px]">{reveal.receiverName}</h1>
          <p className="mt-3 text-[15px] font-medium">Only you can see this person.</p>
        </Card>

        <Card className="space-y-4">
          <h2 className="text-[20px]">Where to send it</h2>
          <p className="whitespace-pre-line text-[17px]">{reveal.address}</p>
          {reveal.phone && <p className="text-[15px] text-muted">Phone: {reveal.phone}</p>}
        </Card>

        <section aria-labelledby="rv-wish" className="space-y-4">
          <h2 id="rv-wish" className="text-[24px]">Their wishlist</h2>
          {reveal.wishlist.length === 0 ? (
            <Empty title="No items yet">They have not added anything to their list.</Empty>
          ) : (
            <ul className="space-y-3">
              {reveal.wishlist.map((w) => {
                const href = safeHref(w.link);
                return (
                  <li key={w.id}>
                    <Card className="space-y-1">
                      <p className="text-[17px] font-semibold">{w.title}</p>
                      {w.price !== undefined && (
                        <p className="text-[15px]">{group ? `${w.price} ${group.currency}` : w.price}</p>
                      )}
                      {w.note && <p className="text-[15px] text-muted">{w.note}</p>}
                      {href && (
                        <a className="inline-block text-[15px] text-accent" href={href} target="_blank" rel="noopener noreferrer">
                          Open link<span className="sr-only"> for {w.title} (opens in a new tab)</span>
                        </a>
                      )}
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="flex flex-wrap gap-3">
          <Link to={`/groups/${id}/messages`} className="inline-flex min-h-11 items-center rounded-full bg-accent px-5 text-[15px] font-medium text-accent-ink hover:opacity-90">Send an anonymous message</Link>
          <Link to={`/groups/${id}/gift`} className="inline-flex min-h-11 items-center rounded-full bg-surface px-5 text-[15px] font-medium hover:bg-line/60">Track your gift</Link>
        </div>
      </div>
    </Page>
  );
}
