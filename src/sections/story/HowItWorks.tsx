import { Panel } from './Panel';
import { Chip } from '../../ui';

const steps = [
  ['Create a group', 'The organizer sets a name, a budget, a draw date, member emails and any off-limits pairs. The organizer takes part too.'],
  ['Join and add a wishlist', 'Members sign in and add a wishlist that only their eventual giver can see.'],
  ['Draw', 'On the draw date, or on demand, the app builds assignments that follow every rule. Nobody, including the organizer, can list them.'],
  ['Reveal', 'Each person sees only who they drew and that person\u2019s wishlist. An email says the draw is done.'],
];

export default function HowItWorks() {
  return (
    <Panel id="how" title="How it works" intro="Four steps from invite to gift. A fifth step covers the person who has to drop out.">
      <ol className="grid gap-4 sm:grid-cols-2">
        {steps.map(([t, d], i) => (
          <li key={t} className="flex gap-4 rounded-pixel border-2 border-ink/15 bg-snow p-4">
            <span aria-hidden="true" className="font-display text-4xl font-black leading-none text-accent">{i + 1}</span>
            <div>
              <h3 className="text-lg font-semibold">{t}</h3>
              <p className="mt-1 max-w-[62ch] text-ink/85">{d}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-4 flex gap-4 rounded-pixel border-2 border-dashed border-ink/30 p-4">
        <span aria-hidden="true" className="font-display text-4xl font-black leading-none text-accent">+</span>
        <div>
          <h3 className="text-lg font-semibold">If someone drops out</h3>
          <p className="mt-1 max-w-[62ch] text-ink/85">The organizer marks a member as out. The app repairs the draw and changes as few cards as it can. Affected people see &ldquo;Your assignment was updated&rdquo; with no reason.</p>
          <p className="mt-3"><Chip>Groups of 4 to 30</Chip></p>
        </div>
      </div>
    </Panel>
  );
}
