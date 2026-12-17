/** Region for every resource (NFR-15). The Amplify CLI takes the region from your AWS profile or AWS_REGION; this is what we expect. */
export const DEFAULT_REGION = 'ap-south-1';

export type Stage = 'sandbox' | 'prod';

/**
 * Production is the Amplify branch named `main`, or any run with SANTA_STAGE=prod.
 * Production gets deletion protection and RETAIN policies; sandboxes can be deleted with one command.
 */
export function detectStage(env: Record<string, string | undefined> = process.env): Stage {
  if (env.SANTA_STAGE === 'prod') return 'prod';
  if (env.SANTA_STAGE === 'sandbox') return 'sandbox';
  return env.AWS_BRANCH === 'main' ? 'prod' : 'sandbox';
}

export const LOG_RETENTION_DAYS = 30;

/** Default throttle for the whole API stage (SDD 5.1). Individual routes can be stricter, see route-table.ts. */
export const DEFAULT_THROTTLE = { rate: 50, burst: 100 };
