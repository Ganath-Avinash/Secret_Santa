import { Panel } from './Panel';

const qa: [string, string][] = [
  ['Can the organizer see who drew whom?', 'No. The organizer sees status, such as whether a gift is bought, but the API never returns anyone else\u2019s assignment.'],
  ['What if two people must not draw each other?', 'Add them as an off-limits pair when you create the group. The draw respects every pair.'],
  ['What happens if someone drops out?', 'The organizer marks them as out and the app repairs the draw. Only the people who need a new match see \u201cYour assignment was updated\u201d, with no reason.'],
  ['How big can a group be?', 'From 4 to 30 people. Two people cannot run a secret exchange, and three is the smallest group the rules can handle.'],
  ['Can anyone at all see the draw?', 'Someone with admin access to the AWS account could decrypt the assignments. The organizer and other participants cannot.'],
];

export default function Faq() {
  return (
    <Panel id="faq" title="Questions">
      <div className="max-w-3xl divide-y-2 divide-ink/15 rounded-pixel border-2 border-ink/15 bg-snow">
        {qa.map(([q, a]) => (
          <details key={q} className="group px-4">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
              {q}
              <span aria-hidden="true" className="label shrink-0 text-accent group-open:hidden">Show</span>
              <span aria-hidden="true" className="label hidden shrink-0 text-accent group-open:inline">Hide</span>
            </summary>
            <p className="max-w-[62ch] pb-4 text-ink/85">{a}</p>
          </details>
        ))}
      </div>
    </Panel>
  );
}
