import { randomInt, randomUUID } from 'node:crypto';
import { KMSClient } from '@aws-sdk/client-kms';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { log } from '../logger';
import type { Deps } from '../ports';
import { DynamoStore } from './dynamo-store';
import { KmsCrypto } from './kms-crypto';

// No 0, O, 1, I, L: easier to read aloud. 31 symbols ^ 10 is about 2^49.5 possibilities.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const inviteCode = (): string => Array.from({ length: 10 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
export const secureRandom = (): number => randomInt(0, 2 ** 32) / 2 ** 32;

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

/** Real dependencies, built once per container on first use. */
export function createAwsDeps(): Deps {
  const region = process.env.AWS_REGION;
  const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region }), { marshallOptions: { removeUndefinedValues: true } });
  return {
    store: new DynamoStore(doc, env('TABLE_NAME')),
    crypto: new KmsCrypto(new KMSClient({ region }), env('KMS_KEY_ARN')),
    now: () => new Date(),
    newId: () => randomUUID(),
    inviteCode,
    random: secureRandom,
    appBaseUrl: process.env.APP_BASE_URL,
    log,
  };
}
