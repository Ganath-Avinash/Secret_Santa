// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WishItem } from '../../../src/domain/types';

const api = {
  getGroup: vi.fn(), getWishlist: vi.fn(), saveWishlist: vi.fn(), searchProducts: vi.fn(),
};
vi.mock('../../../src/app/session', () => ({ useApi: () => api }));
import Wishlist from '../../../src/features/wishlist';

const group = { id: 'g1', name: 'Office', budgetMin: 500, budgetMax: 1000, currency: 'INR', wishlistDeadline: '2026-12-20', drawDate: '2026-12-22' };
const w = (n: number): WishItem[] => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, title: `Thing ${i}` }));
const draw = () => render(
  <MemoryRouter initialEntries={['/groups/g1/wishlist']}>
    <Routes><Route path="/groups/:id/wishlist" element={<Wishlist />} /></Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.getGroup.mockResolvedValue(group);
  api.saveWishlist.mockResolvedValue({ ok: true, overBudget: [] });
});
afterEach(cleanup);

describe('wishlist', () => {
  it('shows counter and blocks save under 3 items', async () => {
    api.getWishlist.mockResolvedValue(w(2));
    draw();
    expect(await screen.findByText(/3 to 10 items/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Save wishlist' }));
    expect(await screen.findByText(/at least 3 items/i)).toBeTruthy();
    expect(api.saveWishlist).not.toHaveBeenCalled();
  });

  it('saves and shows an over budget notice naming the item and max', async () => {
    api.getWishlist.mockResolvedValue(w(3));
    api.saveWishlist.mockResolvedValue({ ok: true, overBudget: ['i1'] });
    draw();
    await userEvent.click(await screen.findByRole('button', { name: 'Save wishlist' }));
    await waitFor(() => expect(api.saveWishlist).toHaveBeenCalled());
    const note = await screen.findByText(/Thing 1 costs more than the group maximum/);
    expect(note.textContent).toMatch(/1,000/);
  });

  it('removes and reorders items', async () => {
    api.getWishlist.mockResolvedValue(w(4));
    draw();
    await screen.findByText(/4 of 3 to 10/);
    await userEvent.click(screen.getByRole('button', { name: 'Move item 1 down' }));
    const first = screen.getAllByLabelText('Title')[0] as HTMLInputElement;
    expect(first.value).toBe('Thing 1');
    await userEvent.click(screen.getByRole('button', { name: 'Remove item 1' }));
    expect(screen.getAllByLabelText('Title')).toHaveLength(3);
  });

  it('product finder adds an item, labels sample data, respects the limit', async () => {
    api.getWishlist.mockResolvedValue(w(9));
    api.searchProducts.mockResolvedValue([
      { id: 'p1', title: 'Mug', price: 300, currency: 'INR', url: 'https://x.test/mug', sample: true },
      { id: 'p2', title: 'Pen', price: 100, currency: 'INR', sample: false },
    ]);
    draw();
    await screen.findByText(/9 of 3 to 10/);
    await userEvent.type(screen.getByLabelText('Search'), 'mug');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(api.searchProducts).toHaveBeenCalledWith('mug', 1000);
    expect(await screen.findAllByText('Sample data')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Add to wishlist: Mug' }));
    expect(screen.getAllByLabelText('Title')).toHaveLength(10);
    const btn = screen.getByRole('button', { name: 'Add to wishlist: Pen' });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    const titles = screen.getAllByLabelText('Title') as HTMLInputElement[];
    expect(titles[9].value).toBe('Mug');
    expect(within(document.body).getAllByDisplayValue('https://x.test/mug')).toHaveLength(1);
    expect(screen.getByText('You have unsaved changes. Save wishlist to keep them.')).toBeTruthy();
    const ev = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });

  it('shows an error state with retry', async () => {
    api.getWishlist.mockRejectedValue(new Error('Network down'));
    draw();
    expect(await screen.findByText('Network down')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
