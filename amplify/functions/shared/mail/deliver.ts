import { keyOf, SK, userPk } from '../keys';
import { RELEASE3 } from '../limits';
import type { Deps, EmailSender, MailQueue, MailRequest } from '../ports';
import { renderEmail } from './templates';

/** Resolves recipients (profile emails for member ids, addresses as given for invitations) and sends one message each. */
export async function deliverMail(deps: Deps, sender: EmailSender, req: MailRequest): Promise<{ sent: number; skipped: number; failed: number }> {
  const addresses = new Set<string>((req.emails ?? []).map((e) => e.trim().toLowerCase()));
  for (const uid of (req.userIds ?? []).slice(0, RELEASE3.mailMaxRecipients)) {
    const p = await deps.store.get(keyOf(userPk(uid), SK.profile));
    if (p && typeof p.email === 'string' && p.email) addresses.add(p.email.toLowerCase());
  }
  const out = { sent: 0, skipped: 0, failed: 0 };
  for (const to of [...addresses].slice(0, RELEASE3.mailMaxRecipients)) {
    try {
      const r = await sender.send(renderEmail(req, to, { appBaseUrl: deps.appBaseUrl }));
      if (r === 'sent') out.sent++;
      else out.skipped++;
    } catch (e) {
      out.failed++;
      deps.log('warn', 'mail.failed', { template: req.template, error: e instanceof Error ? e.name : 'unknown' });
    }
  }
  deps.log('info', 'mail.done', { template: req.template, ...out });
  return out;
}

/** Used by the jobs Lambda, which has a long timeout: sends straight away at one message a second. */
export class InlineMail implements MailQueue {
  constructor(private readonly deps: () => Deps, private readonly sender: EmailSender) {}
  async enqueue(req: MailRequest): Promise<void> {
    await deliverMail(this.deps(), this.sender, req);
  }
}
