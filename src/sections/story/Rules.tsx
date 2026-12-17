import { Panel } from './Panel';
import DropoutDemo from './DropoutDemo';

const rules = [
  'No one draws themselves.',
  'No one draws a person on their off-limits list.',
  'No reciprocal pairs (A draws B and B draws A) in groups of 3 or more, by default. You can turn this off.',
  'Everyone gives exactly once and receives exactly once.',
  'If no valid draw exists, the app says why in plain words, such as \u201cPriya has no one she is allowed to draw\u201d.',
];
const repair = [
  'Remove the person who is out.',
  'Try the simple fix first: their giver gives to their receiver.',
  'Re-solve inside a small random group, so a changed card tells you nothing.',
  'If that fails, widen the group until it works, changing as few cards as possible.',
  'Every other card stays exactly the same. Tests check this.',
];

export default function Rules() {
  return (
    <Panel id="rules" title="Draw rules and dropout repair">
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <h3 className="text-xl font-semibold">Draw rules</h3>
          <ul className="mt-3 list-disc space-y-2 pl-5">{rules.map((r) => <li key={r} className="max-w-[62ch]">{r}</li>)}</ul>
        </div>
        <div>
          <h3 className="text-xl font-semibold">Dropout repair</h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5">{repair.map((r) => <li key={r} className="max-w-[62ch]">{r}</li>)}</ol>
        </div>
      </div>
      <div className="mt-8"><DropoutDemo /></div>
    </Panel>
  );
}
