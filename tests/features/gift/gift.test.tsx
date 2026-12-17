// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = {
  getGift: vi.fn(), savePurchase: vi.fn(), cancelOrder: vi.fn(), getReceivedGift: vi.fn(),
  confirmDelivery: vi.fn(), leaveAfterDraw: vi.fn(),
};
vi.mock('../../../src/app/session', () => ({ useApi: () => api }));
import Gift from '../../../src/features/gift';

function setup() {
  return render(<MemoryRouter initialEntries={['/groups/g1/gift']}><Routes><Route path="/groups/:id/gift" element={<Gift />} /></Routes></MemoryRouter>);
}

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.getGift.mockResolvedValue({ status: 'not_started', hasProof: false });
  api.getReceivedGift.mockResolvedValue({ status: 'not_started' });
});
afterEach(cleanup);

describe('Gift giver', () => {
  it('marks purchased with dates and a proof image', async () => {
    api.savePurchase.mockResolvedValue({ status: 'purchased', purchasedAt: '2026-12-10', expectedBy: '2026-12-20', hasProof: true });
    setup();
    expect(await screen.findByTestId('gift-status')).toHaveTextContent('Not started');
    fireEvent.change(screen.getByLabelText('Order date'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText(/Expected delivery date/), { target: { value: '2026-12-20' } });
    const file = new File(['x'], 'p.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/Screenshot of your order/), { target: { files: [file] } });
    expect(await screen.findByAltText('Preview of your order screenshot')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark as purchased' }));
    await waitFor(() => expect(api.savePurchase).toHaveBeenCalled());
    const arg = api.savePurchase.mock.calls[0][1];
    expect(arg.purchasedAt).toBe('2026-12-10');
    expect(arg.expectedBy).toBe('2026-12-20');
    expect(arg.proofDataUrl).toMatch(/^data:image\/png/);
    expect(await screen.findByTestId('gift-status')).toHaveTextContent('Purchased');
  });

  it('rejects images over 2 MB and non-images', async () => {
    setup();
    await screen.findByTestId('gift-status');
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/Screenshot of your order/), { target: { files: [big] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('larger than 2 MB');
    const txt = new File(['x'], 'a.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText(/Screenshot of your order/), { target: { files: [txt] } });
    expect(await screen.findByText(/choose an image file/)).toBeInTheDocument();
  });

  it('cancel flow: reveal is off by default and is sent as chosen', async () => {
    api.getGift.mockResolvedValue({ status: 'purchased', purchasedAt: '2026-12-10', hasProof: false });
    api.cancelOrder.mockResolvedValue({ status: 'cancelled', hasProof: false });
    const u = userEvent.setup();
    setup();
    await u.click(await screen.findByRole('button', { name: 'Cancel this order' }));
    const box = screen.getByRole('checkbox', { name: 'Show my name to the receiver in this message' });
    expect(box).not.toBeChecked();
    expect(screen.getByText(/will see your apology on their Gift page, but not your name/)).toBeInTheDocument();
    await u.type(screen.getByLabelText('Your apology to the receiver'), 'Sorry');
    await u.click(box);
    expect(screen.getByText(/thank or contact you outside the app/)).toBeInTheDocument();
    expect(screen.queryByText(/can reply/)).toBeNull();
    await u.click(screen.getByRole('button', { name: 'Cancel order and send message' }));
    await waitFor(() => expect(api.cancelOrder).toHaveBeenCalledWith('g1', { message: 'Sorry', revealIdentity: true }));
    expect(await screen.findByTestId('gift-status')).toHaveTextContent('Cancelled');
  });

  it('leave after draw asks first and explains', async () => {
    api.leaveAfterDraw.mockResolvedValue(undefined);
    const u = userEvent.setup();
    setup();
    await screen.findByTestId('gift-status');
    expect(screen.getByText(/They are not told who the old Santa was/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'I can no longer take part' }));
    expect(api.leaveAfterDraw).not.toHaveBeenCalled();
    await u.click(screen.getByRole('button', { name: 'Yes, I am leaving' }));
    await waitFor(() => expect(api.leaveAfterDraw).toHaveBeenCalledWith('g1'));
    expect(await screen.findByText(/no longer taking part/)).toBeInTheDocument();
  });

  it('shows error state', async () => {
    api.getGift.mockRejectedValueOnce(new Error('Boom'));
    setup();
    expect(await screen.findByText('Boom')).toBeInTheDocument();
  });
});

describe('Gift receiver', () => {
  it('shows expected date, proof and confirms delivery', async () => {
    api.getReceivedGift.mockResolvedValueOnce({ status: 'purchased', expectedBy: '2026-12-20', proofDataUrl: 'data:image/png;base64,AAA' })
      .mockResolvedValue({ status: 'delivered' });
    api.confirmDelivery.mockResolvedValue(undefined);
    const u = userEvent.setup();
    setup();
    expect(await screen.findByAltText(/Order screenshot shared/)).toBeInTheDocument();
    expect(screen.getByText(/Expected by/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'I received it' }));
    await waitFor(() => expect(api.confirmDelivery).toHaveBeenCalledWith('g1'));
    expect(await screen.findByText(/marked as received/)).toBeInTheDocument();
  });

  it('shows apology with and without a name', async () => {
    api.getReceivedGift.mockResolvedValue({ status: 'cancelled', cancelApology: { message: 'So sorry', santaName: 'Asha' } });
    setup();
    expect(await screen.findByText('So sorry')).toBeInTheDocument();
    expect(screen.getByText('From Asha')).toBeInTheDocument();
    cleanup();
    api.getReceivedGift.mockResolvedValue({ status: 'cancelled', cancelApology: { message: 'Anonymous sorry' } });
    setup();
    expect(await screen.findByText('Anonymous sorry')).toBeInTheDocument();
    expect(screen.queryByText(/^From /)).toBeNull();
  });
});
