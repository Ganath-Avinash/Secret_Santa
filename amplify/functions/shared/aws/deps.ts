import { randomInt, randomUUID } from 'node:crypto';
import { KMSClient } from '@aws-sdk/client-kms';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { SchedulerClient } from '@aws-sdk/client-scheduler';
import { SESv2Client } from '@aws-sdk/client-sesv2';
import { log } from '../logger';
import { InlineMail } from '../mail/deliver';
import { OutboxMail } from '../mail/outbox';
import { SesSender } from '../mail/ses';
import type { Deps, EmailSender, Scheduler } from '../ports';
import { BedrockIdeas } from './bedrock';
import { DynamoStore } from './dynamo-store';
import { KmsCrypto } from './kms-crypto';
import { AwsScheduler } from './scheduler';

// No 0, O, 1, I, L: easier to read aloud. 31 symbols ^ 10 is about 2^49.5 possibilities.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const inviteCode = (): string => Array.from({ length: 10 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
export const secureRandom = (): number => randomInt(0, 2 ** 32) / 2 ** 32;

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

/** Scheduler adapter, or a no-op that logs when the schedule settings are missing (local runs, tests of the stack). */
function createScheduler(): Scheduler {
  const groupName = process.env.SCHEDULER_GROUP;
  const targetArn = process.env.JOBS_FUNCTION_ARN;
  const roleArn = process.env.SCHEDULER_ROLE_ARN;
  if (!groupName || !targetArn || !roleArn) {
    return {
      upsert: async (name) => log('warn', 'schedule.disabled', { name }),
      remove: async () => undefined,
    };
  }
  return new AwsScheduler(new SchedulerClient({ region: process.env.AWS_REGION }), { groupName, targetArn, roleArn, deadLetterArn: process.env.SCHEDULER_DLQ_ARN });
}

/** SES sender for the jobs Lambda. Sending stays off (log only) while SES_FROM_ADDRESS is unset. */
export function createEmailSender(): EmailSender {
  const from = process.env.SES_FROM_ADDRESS || undefined;
  const region = process.env.SES_REGION || process.env.AWS_REGION;
  return new SesSender({ from, client: from ? new SESv2Client({ region }) : undefined, log });
}

const ideasFromEnv = () => {
  const model = process.env.BEDROCK_MODEL_ID;
  if (process.env.IDEAS_ENABLED !== 'true' || !model) return undefined;
  return new BedrockIdeas(new BedrockRuntimeClient({ region: process.env.BEDROCK_REGION || process.env.AWS_REGION }), model);
};

/** Real dependencies, built once per container on first use. `mail` picks how email leaves: queued for the jobs Lambda, or sent in place. */
export function createAwsDeps(opts: { mail?: 'outbox' | 'inline'; sender?: EmailSender } = {}): Deps {
  const mailMode = opts.mail ?? 'outbox';
  const region = process.env.AWS_REGION;
  const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region }), { marshallOptions: { removeUndefinedValues: true } });
  const store = new DynamoStore(doc, env('TABLE_NAME'));
  const scheduler = createScheduler();
  const now = () => new Date();
  const newId = () => randomUUID();
  const deps: Deps = {
    store,
    crypto: new KmsCrypto(new KMSClient({ region }), env('KMS_KEY_ARN')),
    now,
    newId,
    inviteCode,
    random: secureRandom,
    appBaseUrl: process.env.APP_BASE_URL,
    log,
    scheduler,
    mail: mailMode === 'outbox' ? new OutboxMail(store, scheduler, now, newId) : new InlineMail(() => deps, opts.sender ?? createEmailSender()),
    ideas: ideasFromEnv(),
  };
  return deps;
}
