import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Card, Field, Notice, Page } from '../../components';
import { useApi } from '../../app/session';
import { OCCASION_PRESETS, occasionPreset } from '../../domain/types';
import type { ExchangeType, Group, MatchMode, UserId } from '../../domain/types';
import GroupFields from './GroupFields';
import {
  Check, InviteBox, OffLimitsEditor, errorText, inviteLink, selectClass, useLoad, validateGroup,
} from './shared';
import type { GroupFormValues } from './shared';

const STEPS = ['Details', 'Invites', 'Off-limits pairs'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function GroupNew() {
  const nav = useNavigate();
  const [step, setStep] = useState(0);
  const [group, setGroup] = useState<Group | null>(null);

  return (
    <Page title="Create a group" lead="Three short steps. You can change most of this later." narrow>
      <p className="mb-6 text-[15px] text-muted" aria-live="polite">
        Step {step + 1} of {group?.exchangeType === 'white-elephant' ? 2 : 3}: {STEPS[step]}
      </p>
      {step === 0 && <DetailsStep onDone={(g) => { setGroup(g); setStep(1); }} />}
      {step === 1 && group && (
        <InvitesStep group={group} onDone={() => (group.exchangeType === 'white-elephant' ? nav(`/groups/${group.id}`) : setStep(2))} />
      )}
      {step === 2 && group && (
        <OffLimitsStep groupId={group.id} onDone={() => nav(`/groups/${group.id}`)} />
      )}
      {step === 0 && (
        <p className="mt-8 text-[15px]"><Link className="text-accent" to="/groups">Back to your groups</Link></p>
      )}
    </Page>
  );
}

function DetailsStep({ onDone }: { onDone: (g: Group) => void }) {
  const api = useApi();
  const [v, setV] = useState<GroupFormValues>({
    name: '', budgetMin: '', budgetMax: '', currency: 'INR', wishlistDeadline: '', drawDate: '',
  });
  const [allowReciprocal, setAllowReciprocal] = useState(false);
  const [participates, setParticipates] = useState(true);
  const [matchMode, setMatchMode] = useState<MatchMode>('random');
  const [exchangeType, setExchangeType] = useState<ExchangeType>('secret-santa');
  const [occasion, setOccasion] = useState('christmas');
  const [reveal, setReveal] = useState(false);
  const [stealLimit, setStealLimit] = useState(3);
  const preset = occasionPreset(occasion);
  const elephant = exchangeType === 'white-elephant';
  const [errors, setErrors] = useState<ReturnType<typeof validateGroup>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs = validateGroup(v);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setProblem('');
    try {
      const g = await api.createGroup({
        name: v.name.trim(),
        budgetMin: Number(v.budgetMin),
        budgetMax: Number(v.budgetMax),
        currency: v.currency.trim().toUpperCase(),
        wishlistDeadline: v.wishlistDeadline,
        drawDate: v.drawDate,
        allowReciprocal: elephant ? false : allowReciprocal,
        organiserParticipates: participates,
        occasion,
        exchangeType,
        ...(elephant
          ? { stealLimit }
          : { matchMode, revealAfterExchange: reveal }),
      });
      onDone({ ...g, exchangeType: g.exchangeType ?? exchangeType });
    } catch (err) {
      setProblem(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-8">
      <GroupFields values={v} errors={errors} onChange={(p) => setV((o) => ({ ...o, ...p }))} />
      <fieldset className="space-y-3">
        <legend className="text-[17px] font-semibold">Exchange type</legend>
        {([
          ['secret-santa', preset.exchange, 'Everyone gets a private match and gives one gift. Nobody learns who drew whom.'],
          ['white-elephant', 'White elephant', 'In person. Everyone takes a turn. Gifts are opened and can be stolen.'],
        ] as const).map(([val, label, hint]) => (
          <label key={val} className="flex min-h-11 cursor-pointer items-start gap-3">
            <input type="radio" name="exchangeType" value={val} className="mt-1 h-5 w-5 accent-accent"
              checked={exchangeType === val} onChange={() => setExchangeType(val)} />
            <span>
              <span className="block text-[15px] font-medium">{label}</span>
              <span className="block text-[14px] text-muted">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="space-y-1.5">
        <label htmlFor="occasion" className="block text-[15px] font-medium">Occasion</label>
        <select id="occasion" className={`${selectClass} min-h-11 sm:w-auto`} value={occasion}
          onChange={(e) => setOccasion(e.target.value)}>
          {OCCASION_PRESETS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </div>
      {elephant ? (
        <div className="space-y-1.5">
          <label htmlFor="steal-limit" className="block text-[15px] font-medium">Steal limit</label>
          <select id="steal-limit" className={`${selectClass} min-h-11 sm:w-auto`} value={stealLimit}
            onChange={(e) => setStealLimit(Number(e.target.value))} aria-describedby="steal-limit-hint">
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <p id="steal-limit-hint" className="text-[14px] text-muted">How many times one gift can be stolen. After that it is locked.</p>
        </div>
      ) : (
        <fieldset className="space-y-3">
          <legend className="text-[17px] font-semibold">How should names be matched?</legend>
          {([
            ['random', 'Random', 'Everyone is matched by chance. Nobody has to pick anything.'],
            ['choose', `Choose your ${preset.giver}`, 'Each member can list up to 3 people they would like to give to. The draw follows these wishes where the rules allow. It is a wish, not a promise.'],
          ] as const).map(([val, label, hint]) => (
            <label key={val} className="flex min-h-11 cursor-pointer items-start gap-3">
              <input type="radio" name="matchMode" value={val} className="mt-1 h-5 w-5 accent-accent"
                checked={matchMode === val} onChange={() => setMatchMode(val)} />
              <span>
                <span className="block text-[15px] font-medium">{label}</span>
                <span className="block text-[14px] text-muted">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="space-y-4">
        {!elephant && (
          <Check label="Allow two people to draw each other"
            hint="Off by default. Leave it off so nobody gets a swap that goes both ways."
            checked={allowReciprocal} onChange={setAllowReciprocal} />
        )}
        {!elephant && (
          <Check label={`Let people see who their ${preset.giver} was after the exchange`}
            hint="Off by default. Once gifts are delivered, each member can choose to look up who gave to them. Nothing is shown before then."
            checked={reveal} onChange={setReveal} />
        )}
        <Check label="I am taking part too"
          hint={elephant ? 'You will get a turn like everyone else.' : 'You will draw a name like everyone else. You still never see who drew whom.'}
          checked={participates} onChange={setParticipates} />
      </div>
      <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
      <Button type="submit" busy={busy}>Continue</Button>
    </form>
  );
}

function InvitesStep({ group: g, onDone }: { group: Group; onDone: () => void }) {
  const api = useApi();
  const [text, setText] = useState('');
  const [result, setResult] = useState<{ inviteCode: string; link: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const emails = text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    const bad = emails.filter((s) => !EMAIL.test(s));
    if (bad.length) return setProblem(`These do not look like email addresses: ${bad.join(', ')}`);
    setProblem('');
    if (emails.length === 0) {
      setResult({ inviteCode: g.inviteCode, link: inviteLink(g.inviteCode) });
      return;
    }
    setBusy(true);
    try {
      setResult(await api.inviteMembers(g.id, [...new Set(emails)]));
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <form onSubmit={submit} noValidate className="space-y-5">
        <Field label="Email addresses" multiline value={text} onChange={(e) => setText(e.target.value)}
          hint="Separate with commas or new lines. You can also skip this and share the code or link yourself." />
        <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
        <Button type="submit" variant="secondary" busy={busy}>
          {text.trim() ? 'Create invite' : 'Show invite code and link'}
        </Button>
      </form>
      <div aria-live="polite">
        {result && (
          <div className="space-y-3">
            <Notice tone="ok">Invite ready. No email is sent from here, so share the link or code yourself.</Notice>
            <InviteBox code={result.inviteCode} link={result.link} groupName={g.name} />
          </div>
        )}
      </div>
      <Button onClick={onDone}>Continue</Button>
    </div>
  );
}

function OffLimitsStep({ groupId, onDone }: { groupId: string; onDone: () => void }) {
  const api = useApi();
  const members = useLoad(() => api.getDashboard(groupId), [groupId]);
  const [pairs, setPairs] = useState<Array<[UserId, UserId]>>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const people = (members.data?.members ?? []).filter((m) => m.status !== 'out');

  async function save() {
    setBusy(true);
    setProblem('');
    try {
      if (pairs.length) await api.setOffLimits(groupId, pairs);
      onDone();
    } catch (err) {
      setProblem(errorText(err));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <Card>
        <p className="text-[17px]">
          Pick two people who should not be matched, such as partners who already shop together.
        </p>
        <p className="mt-2 text-[15px] text-muted">
          Your members may not have joined yet. If so, finish here and add pairs later from the group page.
        </p>
      </Card>
      {members.loading && <p role="status" className="text-muted">Loading members…</p>}
      {members.error && <Notice tone="error">We could not load the member list. {members.error}</Notice>}
      {!members.loading && !members.error && people.length < 2 && (
        <Notice>Not enough people have joined yet to make a pair. You can add pairs from the group page later.</Notice>
      )}
      {people.length >= 2 && <OffLimitsEditor people={people} pairs={pairs} onChange={setPairs} />}
      <div aria-live="polite">{problem && <Notice tone="error">{problem}</Notice>}</div>
      <div className="flex flex-wrap gap-3">
        <Button onClick={save} busy={busy}>{pairs.length ? 'Save and finish' : 'Finish'}</Button>
      </div>
    </div>
  );
}
