// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShareInvite, shareLinks } from '../../src/components/ShareInvite';

afterEach(() => { cleanup(); Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); });
const t = { title: 'Join Family & Co', text: 'You are invited to Family & Co. Join here:', url: 'https://x.test/join/AB?c=1&d=2' };

describe('ShareInvite', () => {
  it('encodes links', () => {
    const l = shareLinks(t);
    expect(l.whatsapp).toBe(`https://wa.me/?text=${encodeURIComponent(`${t.text} ${t.url}`)}`);
    expect(l.email).toContain('subject=Join%20Family%20%26%20Co');
    expect(l.sms.startsWith('sms:?&body=')).toBe(true);
    expect(l.whatsapp).not.toContain('&d=2');
  });
  it('calls navigator.share when present', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    render(<ShareInvite {...t} />);
    await userEvent.click(screen.getByRole('button', { name: 'Share the invite' }));
    expect(share).toHaveBeenCalledWith(t);
  });
  it('falls back to links with noopener', () => {
    render(<ShareInvite {...t} />);
    for (const n of ['WhatsApp', 'Email', 'Text message']) expect(screen.getByRole('link', { name: n }).getAttribute('rel')).toContain('noopener');
  });
  it('falls back to links when sharing fails', async () => {
    Object.defineProperty(navigator, 'share', { value: vi.fn().mockRejectedValue(new Error('no')), configurable: true });
    render(<ShareInvite {...t} />);
    await userEvent.click(screen.getByRole('button', { name: 'Share the invite' }));
    expect(await screen.findByRole('link', { name: 'WhatsApp' })).toBeTruthy();
  });
});
