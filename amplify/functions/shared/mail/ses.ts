import { SendEmailCommand, type SESv2Client } from '@aws-sdk/client-sesv2';
import { RELEASE3 } from '../limits';
import type { EmailMessage, EmailSender } from '../ports';

type LogFn = (level: 'info' | 'warn' | 'error', event: string, fields?: Record<string, unknown>) => void;

export interface SesSenderOptions {
  /** Verified sender address (SES_FROM_ADDRESS). Unset means sending is switched off and messages are only logged. */
  from?: string;
  client?: Pick<SESv2Client, 'send'>;
  minGapMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log: LogFn;
}

/**
 * Sends one email at a time through SES v2 with at least one second between sends (SDD 6.4; the SES sandbox allows one a second).
 * The gap is kept per Lambda container. Several containers at once could go faster; see docs/ARCHITECTURE_NOTES.md.
 *
 * Identity verification (SES, region ap-south-1 or SES_REGION): the `from` address or its domain must be a verified identity
 * in the same region. While the account is in the SES sandbox, every recipient must be verified too; a recipient that is not
 * is skipped with a log line and never fails the request. Ask AWS for production access before inviting strangers (SDD SD-3).
 */
export class SesSender implements EmailSender {
  private last = 0;
  private readonly gap: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly o: SesSenderOptions) {
    this.gap = o.minGapMs ?? RELEASE3.mailGapMs;
    this.now = o.now ?? Date.now;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  get enabled(): boolean {
    return Boolean(this.o.from && this.o.client);
  }

  async send(m: EmailMessage): Promise<'sent' | 'skipped'> {
    if (!this.o.from || !this.o.client) {
      // The subject is a fixed template line, so it is safe to log. The address is not logged.
      this.o.log('info', 'mail.disabled', { subject: m.subject });
      return 'skipped';
    }
    const wait = this.last + this.gap - this.now();
    if (wait > 0) await this.sleep(wait);
    this.last = this.now();
    try {
      await this.o.client.send(
        new SendEmailCommand({
          FromEmailAddress: this.o.from,
          Destination: { ToAddresses: [m.to] },
          Content: { Simple: { Subject: { Data: m.subject, Charset: 'UTF-8' }, Body: { Text: { Data: m.text, Charset: 'UTF-8' }, Html: { Data: m.html, Charset: 'UTF-8' } } } },
        }),
      );
      return 'sent';
    } catch (e) {
      const name = e instanceof Error ? e.name : 'unknown';
      // Sandbox: "Email address is not verified". Not an error for us: the in-app notice still exists.
      if (name === 'MessageRejected' || name === 'MailFromDomainNotVerifiedException') {
        this.o.log('warn', 'mail.rejected', { error: name });
        return 'skipped';
      }
      throw e;
    }
  }
}
