import { Link } from 'react-router-dom';
import { Button, Card, Empty, Notice, Page } from '../../components';
import { useApi } from '../../app/session';
import { Chip, ROLE_LABEL, STATE_LABEL, useLoad } from './shared';

export default function GroupList() {
  const api = useApi();
  const { data, error, loading, reload } = useLoad(() => api.listGroups(), [api]);

  return (
    <Page
      title="Your groups"
      lead="Every gift swap you organise or take part in."
    >
      <div className="mb-8 flex">
        <Link to="/groups/new" className="inline-flex min-h-11 items-center justify-center rounded-full bg-accent px-5 text-[15px] font-medium text-accent-ink hover:opacity-90">
          Create a group
        </Link>
      </div>

      <div aria-live="polite">
        {loading && <p role="status" className="py-10 text-muted">Loading your groups…</p>}
        {error && (
          <div className="space-y-4">
            <Notice tone="error">We could not load your groups. {error}</Notice>
            <Button variant="secondary" onClick={() => void reload()}>Try again</Button>
          </div>
        )}
      </div>

      {!loading && !error && data && data.length === 0 && (
        <Empty title="No groups yet">
          <p>Create a group and invite your friends, or open an invite link someone sent you.</p>
        </Empty>
      )}

      {data && data.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2" aria-label="Your groups">
          {data.map((g) => (
            <li key={g.id}>
              <Link to={`/groups/${g.id}`} className="block h-full rounded-3xl bg-surface p-6 transition hover:bg-line/60 sm:p-8">
                <Card className="!bg-transparent !p-0">
                  <h2 className="text-[22px] font-semibold">{g.name}</h2>
                  <p className="mt-1 text-[15px] text-muted">{g.memberCount} {g.memberCount === 1 ? 'person' : 'people'}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Chip tone={g.role === 'organiser' ? 'accent' : 'plain'}>{ROLE_LABEL[g.role]}</Chip>
                    <Chip tone={g.state === 'DRAWN' || g.state === 'DELIVERED' ? 'ok' : 'plain'}>{STATE_LABEL[g.state]}</Chip>
                  </div>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
