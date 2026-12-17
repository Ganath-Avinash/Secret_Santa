import type { EmailMessage, MailRequest } from '../ports';

/**
 * Email templates (SDD 6.4, FR-8.3). They contain no member name, no group name and no giver information:
 * every recipient of one template gets the same words. The only variable parts are a link and the kind of reminder.
 * Group names are left out too, because an organiser may type a person's name into one.
 */
export const BRAND = 'Secret Santa, Sorted';

const REMINDER_LINES: Record<NonNullable<MailRequest['reminder']>, { subject: string; line: string }> = {
  wishlist: { subject: 'Reminder: wishlist deadline is tomorrow', line: 'The wishlist deadline for your group is tomorrow. Make sure your wishlist has at least 3 items.' },
  draw_day: { subject: 'Reminder: the draw is today', line: 'The draw for your group happens today. You will get a message when it is done.' },
  exchange: { subject: 'Reminder: gift exchange time', line: 'It is time for the gift exchange. Check your gift status in the app.' },
};

export interface RenderOpts {
  appBaseUrl?: string;
}

export function renderEmail(req: MailRequest, to: string, opts: RenderOpts = {}): EmailMessage {
  const base = (opts.appBaseUrl ?? '').replace(/\/+$/, '');
  const open = base ? `${base}/groups/${encodeURIComponent(req.groupId)}` : '';
  let subject: string;
  let lines: string[];
  let link = open;
  switch (req.template) {
    case 'invite':
      subject = 'You are invited to a Secret Santa group';
      lines = ['Someone invited you to a Secret Santa group.', 'Open the link to see the budget and the draw date, then join.'];
      link = req.link ?? '';
      break;
    case 'draw_ready':
      subject = 'The Secret Santa draw is done';
      lines = ['The draw for your group is done.', 'Open the app to see who you are buying for.'];
      break;
    case 'assignment_updated':
      subject = 'Your Secret Santa assignment was updated';
      lines = ['Your assignment was updated.', 'Open the app to see your current receiver.'];
      break;
    case 'reminder': {
      const r = REMINDER_LINES[req.reminder ?? 'wishlist'];
      subject = r.subject;
      lines = [r.line];
      break;
    }
  }
  const text = [...lines, ...(link ? ['', link] : []), '', `${BRAND}. You get this because you are part of a group. We never put names in emails.`].join('\n');
  const html =
    `<p>${lines.map(esc).join('</p><p>')}</p>` +
    (link ? `<p><a href="${esc(link)}">${esc(link)}</a></p>` : '') +
    `<p style="color:#666;font-size:12px">${esc(BRAND)}. You get this because you are part of a group. We never put names in emails.</p>`;
  return { to, subject, text, html };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
