import { createAwsDeps, createEmailSender } from '../shared/aws/deps';
import { processOutbox } from '../shared/mail/outbox';
import type { Deps, EmailSender, ReminderKind } from '../shared/ports';
import { dailyJob, runScheduledDraw, sendReminder } from '../shared/services/scheduled';

/**
 * The `jobs` Lambda (SDD 3, 6.5). Started by EventBridge Scheduler (one-time schedules created by the api Lambda) and by one daily rule.
 * It is the only function allowed to call SES. Event shapes:
 *   { task: 'draw', groupId }                  the scheduled draw for a group or a pod
 *   { task: 'reminder', groupId, kind }        wishlist | draw_day | exchange
 *   { task: 'mail', outboxId }                 send a queued email batch (invitations, draw complete, assignment updated)
 *   { task: 'daily' }                          address and proof clean-up, pod closing, overdue draws
 * It throws on real failures so Scheduler retries and the error alarm fires. Duplicate deliveries are harmless: every task checks state first.
 */
export type JobEvent =
  | { task: 'draw'; groupId: string }
  | { task: 'reminder'; groupId: string; kind: ReminderKind }
  | { task: 'mail'; outboxId: string }
  | { task: 'daily' };

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const KINDS: readonly string[] = ['wishlist', 'draw_day', 'exchange'];

export function parseJobEvent(raw: unknown): JobEvent {
  const e = raw as Record<string, unknown> | null;
  const str = (k: string) => (typeof e?.[k] === 'string' && ID_RE.test(e[k] as string) ? (e[k] as string) : null);
  switch (e?.task) {
    case 'draw': {
      const groupId = str('groupId');
      if (groupId) return { task: 'draw', groupId };
      break;
    }
    case 'reminder': {
      const groupId = str('groupId');
      if (groupId && typeof e.kind === 'string' && KINDS.includes(e.kind)) return { task: 'reminder', groupId, kind: e.kind as ReminderKind };
      break;
    }
    case 'mail': {
      const outboxId = str('outboxId');
      if (outboxId) return { task: 'mail', outboxId };
      break;
    }
    case 'daily':
      return { task: 'daily' };
  }
  throw new Error('Unknown job event');
}

export type JobsHandler = (event: unknown) => Promise<Record<string, unknown>>;

/** Builds the handler for the given dependencies and email sender. Tests pass in-memory fakes. */
export function createJobsHandler(deps: Deps, sender: EmailSender): JobsHandler {
  return async (raw) => {
    const e = parseJobEvent(raw);
    deps.log('info', 'job.start', { task: e.task });
    switch (e.task) {
      case 'draw':
        return { task: e.task, result: await runScheduledDraw(deps, e.groupId) };
      case 'reminder':
        return { task: e.task, ...(await sendReminder(deps, e.groupId, e.kind)) };
      case 'mail':
        return { task: e.task, ...(await processOutbox(deps, sender, e.outboxId)) };
      case 'daily':
        return { task: e.task, ...(await dailyJob(deps)) };
    }
  };
}

let cached: JobsHandler | undefined;

/** Lambda entry point. Email is sent in place (this function has the long timeout), at one message a second. */
export const handler: JobsHandler = (event) => {
  if (!cached) {
    const sender = createEmailSender();
    cached = createJobsHandler(createAwsDeps({ mail: 'inline', sender }), sender);
  }
  return cached(event);
};
