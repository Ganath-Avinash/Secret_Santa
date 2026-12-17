import { Panel } from './Panel';
import { Chip } from '../../ui';

const tiers: { name: string; note: string; items: [string, string][] }[] = [
  { name: 'Core', note: 'Must work', items: [
    ['Amplify Hosting', 'Deploys the React frontend and runs CI/CD.'],
    ['Cognito', 'Handles sign-in and decides who can read which assignment.'],
    ['API Gateway', 'Gives the backend an HTTPS front door.'],
    ['Lambda', 'Runs the draw engine, the repair engine and the API handlers.'],
    ['DynamoDB', 'Stores groups, members, off-limits pairs and encrypted assignments.'],
  ] },
  { name: 'Valuable', note: 'Low risk, added next', items: [
    ['KMS', 'Encrypts assignments before they are written.'],
    ['EventBridge Scheduler', 'Triggers the draw and sends reminders on time.'],
    ['SES', 'Sends the \u201cyour draw is ready\u201d and reminder emails.'],
    ['CloudWatch', 'Collects logs and a small dashboard.'],
  ] },
  { name: 'Stretch', note: 'Only if the rest works', items: [
    ['Step Functions', 'Runs draw, validate, save and notify with visible retries.'],
    ['Bedrock', 'Suggests one-line gift ideas from a wishlist and budget. Off by default.'],
  ] },
];

export default function AwsStack() {
  return (
    <Panel id="aws" title="Built on AWS" intro="Each service has one job we can state in a sentence. If it has none, it stays out.">
      <div className="grid gap-4 lg:grid-cols-3">
        {tiers.map((t) => (
          <section key={t.name} aria-labelledby={`aws-${t.name}`} className="rounded-pixel border-2 border-ink/15 bg-snow p-4">
            <h3 id={`aws-${t.name}`} className="text-xl font-semibold">{t.name}</h3>
            <p className="mt-1"><Chip>{t.note}</Chip></p>
            <dl className="mt-4 space-y-3">
              {t.items.map(([n, d]) => (
                <div key={n}><dt className="font-semibold">{n}</dt><dd className="text-ink/85">{d}</dd></div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Panel>
  );
}
