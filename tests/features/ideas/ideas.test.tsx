// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockSession, renderAt, state } from '../helpers';

vi.mock('../../../src/app/session', () => mockSession());
import Ideas from '../../../src/features/ideas';

const api = { getGiftIdeas: vi.fn() };
beforeEach(() => { api.getGiftIdeas.mockReset(); state.api = api; });
afterEach(cleanup);

describe('Ideas', () => {
  it('lists ideas with the privacy note and a link back', async () => {
    api.getGiftIdeas.mockResolvedValue({ enabled: true, ideas: ['A book'], source: 'sample' });
    renderAt(<Ideas />, '/groups/:id/ideas', '/groups/g1/ideas');
    expect(await screen.findByText('A book')).toBeInTheDocument();
    expect(screen.getByText(/They do not know who you are/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /reveal/i })).toHaveAttribute('href', '/groups/g1/reveal');
  });
  it('explains when switched off', async () => {
    api.getGiftIdeas.mockResolvedValue({ enabled: false, ideas: [], source: 'sample' });
    renderAt(<Ideas />, '/groups/:id/ideas', '/groups/g1/ideas');
    expect(await screen.findByText('Gift ideas are switched off')).toBeInTheDocument();
  });
});
