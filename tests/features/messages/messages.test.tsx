// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessageItem } from '../../../src/domain/types';

const api = {
  listMessages: vi.fn(), sendMessage: vi.fn(), reportMessage: vi.fn(), sendNudge: vi.fn(),
  thankYou: vi.fn(), getReceivedGift: vi.fn(), getGroup: vi.fn(),
};
vi.mock('../../../src/app/session', () => ({ useApi: () => api }));
import Messages from '../../../src/features/messages';

const msgs: MessageItem[] = [
  { id: 'a', threadId: 't1', createdAt: '2026-12-01T10:00:00Z', direction: 'fromSanta', body: 'Hello from me', mine: true },
  { id: 'b', threadId: 't1', createdAt: '2026-12-02T10:00:00Z', direction: 'fromReceiver', body: 'Thanks, who are you?', mine: false },
  { id: 'c', threadId: 't2', createdAt: '2026-12-03T10:00:00Z', direction: 'fromSanta', body: 'Old Santa words', mine: false, closed: true },
  { id: 'd', threadId: 't3', createdAt: '2026-12-04T10:00:00Z', direction: 'fromSanta', body: 'New Santa words', mine: false },
];

function setup() {
  return render(<MemoryRouter initialEntries={['/groups/g1/messages']}><Routes><Route path="/groups/:id/messages" element={<Messages />} /></Routes></MemoryRouter>);
}

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.getGroup.mockResolvedValue({ id: 'g1', occasion: 'christmas' });
  api.listMessages.mockResolvedValue(msgs);
  api.getReceivedGift.mockResolvedValue({ status: 'purchased' });
  api.sendMessage.mockResolvedValue(undefined);
  api.sendNudge.mockResolvedValue(undefined);
  api.reportMessage.mockResolvedValue(undefined);
  api.thankYou.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('Messages', () => {
  it('shows the giver thread, counter and sends as santa', async () => {
    const u = userEvent.setup();
    setup();
    expect(await screen.findByText('Hello from me')).toBeInTheDocument();
    expect(screen.getByText(/0 of 500 characters/)).toBeInTheDocument();
    await u.type(screen.getByLabelText('Your message'), 'Hi');
    expect(screen.getByText(/2 of 500 characters/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(api.sendMessage).toHaveBeenCalledWith('g1', 'Hi', 'santa'));
  });

  it('nudge confirms that sender is hidden', async () => {
    const u = userEvent.setup();
    setup();
    await screen.findByText('Hello from me');
    await u.click(screen.getByRole('button', { name: 'Nudge about their wishlist' }));
    expect(await screen.findByText(/will not see who sent it/, { selector: '[role=status]' })).toBeInTheDocument();
    expect(api.sendNudge).toHaveBeenCalledWith('g1');
  });

  it('receiver tab: closed thread read-only, report, reply, thank you gated', async () => {
    const u = userEvent.setup();
    setup();
    await screen.findByText('Hello from me');
    await u.click(screen.getByRole('tab', { name: 'From your Secret Santa' }));
    expect(screen.getByText(/This conversation was closed because your Santa changed/)).toBeInTheDocument();
    expect(screen.getByText('Old Santa words')).toBeInTheDocument();
    // only the open message has a report button
    const reports = screen.getAllByRole('button', { name: /^Report message/ });
    expect(reports).toHaveLength(1);
    await u.click(reports[0]);
    await waitFor(() => expect(api.reportMessage).toHaveBeenCalledWith('g1', 'd'));
    await u.type(screen.getByLabelText('Your reply'), 'Thank you!');
    await u.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(api.sendMessage).toHaveBeenCalledWith('g1', 'Thank you!', 'receiver'));
    expect(screen.getByRole('button', { name: 'Say thank you' })).toBeDisabled();
  });

  it('thank you is available after delivery and works once', async () => {
    api.getReceivedGift.mockResolvedValue({ status: 'delivered' });
    const u = userEvent.setup();
    setup();
    await screen.findByText('Hello from me');
    await u.click(screen.getByRole('tab', { name: 'From your Secret Santa' }));
    await u.type(await screen.findByLabelText('Your thank you'), 'Lovely');
    await u.click(screen.getByRole('button', { name: 'Say thank you' }));
    await waitFor(() => expect(api.thankYou).toHaveBeenCalledWith('g1', 'Lovely'));
    expect(await screen.findByText(/Your Santa stays anonymous/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Say thank you' })).toBeNull();
  });

  it('shows an error with retry when loading fails', async () => {
    api.listMessages.mockRejectedValueOnce(new Error('Network down'));
    setup();
    expect(await screen.findByText('Network down')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('uses the occasion wording', async () => {
    api.getGroup.mockResolvedValue({ id: 'g1', occasion: 'hanukkah' });
    setup();
    expect(await screen.findByText('You write as their Hanukkah Harry')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'From your Hanukkah Harry' })).toBeInTheDocument();
  });

  it('shows an in-person notice for white elephant', async () => {
    api.getGroup.mockResolvedValue({ id: 'g1', occasion: 'christmas', exchangeType: 'white-elephant' });
    setup();
    expect(await screen.findByText(/played in person/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to group' })).toHaveAttribute('href', '/groups/g1');
  });
});
