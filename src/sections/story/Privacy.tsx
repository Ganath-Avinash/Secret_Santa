import { Panel } from './Panel';

const promise = [
  'The organizer cannot see who drew whom.',
  'Other participants cannot see the draw.',
  'Assignments are encrypted before they are stored.',
  'The API returns only your own assignment, tied to your sign-in.',
  'Logs never contain assignments.',
];
const limits = [
  'Someone with admin access to the AWS account could decrypt the assignments.',
  'We do not claim that nobody at all can see the draw.',
];

export default function Privacy() {
  return (
    <Panel id="privacy" title="What we can and cannot promise" intro="A private draw is the whole point, so here are the limits as well as the promise.">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-pixel border-2 border-go/50 bg-snow p-5">
          <h3 className="text-xl font-semibold">What we promise</h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 marker:text-go">
            {promise.map((p) => <li key={p} className="max-w-[62ch]">{p}</li>)}
          </ul>
        </div>
        <div className="rounded-pixel border-2 border-ink/40 bg-snow p-5">
          <h3 className="text-xl font-semibold">What we do not promise</h3>
          <ul className="mt-3 list-disc space-y-2 pl-5 marker:text-ink">
            {limits.map((p) => <li key={p} className="max-w-[62ch]">{p}</li>)}
          </ul>
          <p className="mt-4 max-w-[62ch] text-ink/85">The About page in the app says the same thing.</p>
        </div>
      </div>
    </Panel>
  );
}
