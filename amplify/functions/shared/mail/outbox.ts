import { keyOf, outboxPk, SK } from '../keys';
import { RELEASE3 } from '../limits';
import { cond, type Deps, type EmailSender, type MailQueue, type MailRequest, type Scheduler, type Store } from '../ports';
import { deliverMail } from './deliver';

/**
 * Used by the api and draw-repair Lambdas, which sit behind API Gateway's 30 second limit and cannot send 30 emails at one a second.
 * enqueue() saves the request (ids and addresses only, no names, expires in 3 days) and asks Scheduler to wake the jobs Lambda shortly,
 * which sends the batch. Only the jobs Lambda may call SES.
 */
export class OutboxMail implements MailQueue {
  constructor(
    private readonly store: Store,
    private readonly scheduler: Scheduler,
    private readonly now: () => Date,
    private readonly newId: () => string,
  ) {}

  async enqueue(req: MailRequest): Promise<void> {
    const id = this.newId();
    const nowSec = Math.floor(this.now().getTime() / 1000);
    await this.store.put({ ...keyOf(outboxPk(id), SK.outbox), request: req, ttl: nowSec + 3 * 86_400 });
    await this.scheduler.upsert(`mail-${id}`, new Date(this.now().getTime() + RELEASE3.mailDelaySec * 1000), { task: 'mail', outboxId: id });
  }
}

/** Jobs Lambda side. Claims the item first (delete if present) so a repeated schedule cannot send the batch twice. */
export async function processOutbox(deps: Deps, sender: EmailSender, outboxId: string): Promise<{ found: boolean }> {
  const key = keyOf(outboxPk(outboxId), SK.outbox);
  const item = await deps.store.get(key);
  if (!item) return { found: false };
  try {
    await deps.store.delete(key, cond.itemExists());
  } catch {
    return { found: false }; // another run claimed it
  }
  await deliverMail(deps, sender, item.request as MailRequest);
  return { found: true };
}
