import { useState } from 'react';
import { Button } from './Button';

export interface ShareTarget { title: string; text: string; url: string }

/** Links for apps that have no share sheet. Everything is URL-encoded. */
export function shareLinks({ title, text, url }: ShareTarget) {
  const body = `${text} ${url}`;
  return {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(body)}`,
    email: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`,
    sms: `sms:?&body=${encodeURIComponent(body)}`,
  };
}

const linkClass = 'inline-flex min-h-11 items-center rounded-full bg-surface px-5 text-[15px] font-medium text-fg hover:bg-line/60';

/** "Share the invite": the device share sheet when there is one, otherwise plain links. */
export function ShareInvite({ title, text, url, label = 'Share the invite', forceLinks }: ShareTarget & { label?: string; forceLinks?: boolean }) {
  const canShare = !forceLinks && typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const [failed, setFailed] = useState(false);
  async function share() {
    try {
      await navigator.share({ title, text, url });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setFailed(true);
    }
  }
  if (canShare && !failed) return <Button variant="secondary" onClick={() => void share()}>{label}</Button>;
  const l = shareLinks({ title, text, url });
  return (
    <div role="group" aria-label={label} className="space-y-2">
      <p className="text-[14px] text-muted">{label}</p>
      <div className="flex flex-wrap gap-2">
        <a className={linkClass} href={l.whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp</a>
        <a className={linkClass} href={l.email} rel="noopener">Email</a>
        <a className={linkClass} href={l.sms} rel="noopener">Text message</a>
      </div>
    </div>
  );
}
