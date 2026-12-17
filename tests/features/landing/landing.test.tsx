// @vitest-environment jsdom
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockSession, renderAt, state } from '../helpers';

vi.mock('../../../src/app/session', () => mockSession());
import Landing from '../../../src/features/landing';

afterEach(() => { cleanup(); state.session = null; });

describe('Landing', () => {
  it('sends signed-out visitors to sign up', () => {
    renderAt(<Landing />, '/');
    expect(screen.getByRole('link', { name: 'Organise a group' }).getAttribute('href')).toBe('/sign-up');
  });
  it('sends signed-in users to create a group', () => {
    state.session = { userId: 'u', email: 'a@b.co', name: 'A' };
    renderAt(<Landing />, '/');
    expect(screen.getByRole('link', { name: 'Organise a group' }).getAttribute('href')).toBe('/groups/new');
  });
  it('lists five steps', () => {
    renderAt(<Landing />, '/');
    expect(screen.getAllByRole('listitem').length).toBe(5);
  });
  it('joins by code', async () => {
    renderAt(<Landing />, '/');
    await userEvent.click(screen.getByRole('button', { name: 'Join a group' }));
    expect(screen.getByText('Enter the invite code.')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Invite code'), 'ab12cd');
    await userEvent.click(screen.getByRole('button', { name: 'Join a group' }));
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/join/AB12CD'));
  });
});
