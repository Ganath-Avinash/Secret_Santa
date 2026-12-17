import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Card, Empty, Loading, Notice, Page } from '../../components';
import { useApi } from '../../app/session';
import type { GiftIdeas } from '../../domain/types';

export default function Ideas() {
  const { id = '' } = useParams();
  const api = useApi();
  const [data, setData] = useState<GiftIdeas | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setData(null);
    setError('');
    api.getGiftIdeas(id).then(setData, (e) => setError(e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.'));
  }, [api, id]);

  const back = <Link to={`/groups/${id}/reveal`} className="inline-flex min-h-11 items-center text-accent underline">Back to your reveal</Link>;

  return (
    <Page title="Gift ideas" narrow>
      {error ? <Notice tone="error">{error}</Notice>
        : !data ? <Loading label="Loading ideas" />
        : !data.enabled ? (
          <Card>
            <h2 className="text-[22px] font-semibold">Gift ideas are switched off</h2>
            <p className="mt-2 text-muted">This feature is not turned on right now. Your person's wishlist is still the best place to look.</p>
          </Card>
        ) : (
          <div className="space-y-4">
            <p className="text-muted">Suggestions from your person's wishlist and the group budget. They do not know who you are.</p>
            {data.ideas.length === 0 ? <Empty title="No ideas yet">Check back after the wishlist has a few items.</Empty> : (
              <ul className="space-y-3">{data.ideas.map((i) => <li key={i} className="rounded-2xl bg-surface px-5 py-4 text-[17px]">{i}</li>)}</ul>
            )}
          </div>
        )}
      <div className="mt-8">{back}</div>
    </Page>
  );
}
