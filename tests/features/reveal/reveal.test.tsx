// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = { getGroup: vi.fn(), getReveal: vi.fn() };
vi.mock('../../../src/app/session', () => ({ useApi: () => api }));
import Reveal from '../../../src/features/reveal';

const group = { id: 'g1', name: 'Office', currency: 'INR', drawDate: '2026-12-22' };
const draw = () => render(
  <MemoryRouter initialEntries={['/groups/g1/reveal']}>
    <Routes><Route path="/groups/:id/reveal" element={<Reveal />} /></Routes>
  </MemoryRouter>,
);
beforeEach(() => { api.getGroup.mockReset().mockResolvedValue(group); api.getReveal.mockReset(); });
afterEach(cleanup);

describe('reveal', () => {
  it('shows not-yet state with date', async () => {
    api.getReveal.mockResolvedValue(null);
    draw();
    expect(await screen.findByText('The draw has not happened yet')).toBeTruthy();
    expect(screen.getByText(/The draw is on/).textContent).toMatch(/2026/);
  });

  it('shows receiver, privacy line, safe links and navigation', async () => {
    api.getReveal.mockResolvedValue({
      receiverName: 'Priya', address: '1 Main Road', phone: '555 0100',
      wishlist: [
        { id: 'a', title: 'Book', link: 'https://shop.test/book' },
        { id: 'b', title: 'Bad', link: 'javascript:alert(1)' },
      ],
    });
    draw();
    expect(await screen.findByRole('heading', { name: 'Priya' })).toBeTruthy();
    expect(screen.getByText('Only you can see this person.')).toBeTruthy();
    expect(screen.getByText('1 Main Road')).toBeTruthy();
    expect(screen.getByText(/555 0100/)).toBeTruthy();
    const links = screen.getAllByRole('link', { name: /Open link/ });
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('target')).toBe('_blank');
    expect(links[0].getAttribute('rel')).toContain('noopener');
    expect(screen.getByRole('link', { name: /message/i }).getAttribute('href')).toBe('/groups/g1/messages');
    expect(screen.getByRole('link', { name: /gift/i }).getAttribute('href')).toBe('/groups/g1/gift');
  });

  it('shows an error state', async () => {
    api.getReveal.mockRejectedValue(new Error('Boom'));
    draw();
    expect(await screen.findByText('Boom')).toBeTruthy();
  });

  it('uses the occasion wording', async () => {
    api.getGroup.mockResolvedValue({ ...group, occasion: 'eid' });
    api.getReveal.mockResolvedValue({ receiverName: 'Priya', address: 'x', wishlist: [] });
    draw();
    expect(await screen.findByText('You are the Secret Eidi for')).toBeTruthy();
  });

  it('shows an in-person notice for white elephant', async () => {
    api.getGroup.mockResolvedValue({ ...group, exchangeType: 'white-elephant' });
    draw();
    expect(await screen.findByText(/played in person/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to group' }).getAttribute('href')).toBe('/groups/g1');
    expect(api.getReveal).not.toHaveBeenCalled();
  });
});
