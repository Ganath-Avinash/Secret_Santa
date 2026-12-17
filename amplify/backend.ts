import { defineBackend } from '@aws-amplify/backend';
import { Annotations } from 'aws-cdk-lib';
import { auth } from './auth/resource';
import { DEFAULT_REGION, detectStage } from './infra/config';
import { SantaApi } from './infra/santa-api';

/**
 * Secret Santa, Sorted. Amplify Gen 2 backend.
 * - Auth: Cognito (email and password).
 * - No generated data API (D-3): the API is hand-written in ./infra and ./functions.
 * Deploy region: ap-south-1. Set AWS_REGION=ap-south-1 (or use a profile in that region) before `npx ampx sandbox`.
 */
const backend = defineBackend({ auth });

const stage = detectStage();
const stack = backend.createStack('santa-api');

if (!/^\$\{Token/.test(stack.region) && stack.region !== DEFAULT_REGION) {
  Annotations.of(stack).addWarning(`Deploying to ${stack.region}. The design expects ${DEFAULT_REGION} (NFR-15).`);
}

const api = new SantaApi(stack, 'SantaApi', {
  userPool: backend.auth.resources.userPool,
  userPoolClient: backend.auth.resources.userPoolClient,
  stage,
  allowedOrigins: process.env.SANTA_ALLOWED_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean),
  appBaseUrl: process.env.SANTA_APP_URL,
  // Email (FR-7.1): unset means no email leaves; notices still appear in the app.
  sesFromAddress: process.env.SES_FROM_ADDRESS || undefined,
  sesRegion: process.env.SES_REGION || undefined,
  // Gift ideas (FR-11.3): off unless both are set.
  ideasEnabled: process.env.IDEAS_ENABLED === 'true',
  bedrockModelId: process.env.BEDROCK_MODEL_ID || undefined,
});

if (stage === 'prod') {
  backend.auth.resources.cfnResources.cfnUserPool.deletionProtection = 'ACTIVE';
}

// Written to amplify_outputs.json for the web app (API URL; user pool ids are added by Amplify's auth output).
backend.addOutput({
  custom: {
    apiUrl: api.apiUrl,
    region: stack.region,
    userPoolId: backend.auth.resources.userPool.userPoolId,
    userPoolClientId: backend.auth.resources.userPoolClient.userPoolClientId,
  },
});
