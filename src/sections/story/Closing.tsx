import { Panel } from './Panel';

export default function Closing() {
  return (
    <Panel id="start" tone="sunrise" title="Ready when your group is">
      <p className="max-w-[62ch] text-lg">Set a budget, add the pairs who must not match, and send the invite. The draw stays private, and a late dropout will not spoil it.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <a href="/groups/new" className="inline-flex min-h-11 items-center justify-center rounded-pixel bg-ink px-6 font-semibold text-snow transition-colors hover:bg-accent">Start a group</a>
        <a href="#how" className="inline-flex min-h-11 items-center justify-center rounded-pixel border-2 border-ink bg-snow/70 px-6 font-semibold text-ink transition-colors hover:bg-snow">See how it works</a>
      </div>
    </Panel>
  );
}
