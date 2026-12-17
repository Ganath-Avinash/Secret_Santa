// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = { getMe: vi.fn(), updateMe: vi.fn(), deleteAccount: vi.fn() };
const refresh = vi.fn();
vi.mock('../../../src/app/session', () => ({ useApi: () => api, useSession: () => ({ api, session: null, ready: true, refresh }) }));
import Account from '../../../src/features/account';

const me = { id: 'u1', name: 'Asha', email: 'asha@example.com' };
const draw = () => render(
  <MemoryRouter initialEntries={['/account']}>
    <Routes>
      <Route path="/account" element={<Account />} />
      <Route path="/" element={<p>home</p>} />
    </Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  [...Object.values(api), refresh].forEach((f) => f.mockReset());
  api.getMe.mockResolvedValue(me);
  refresh.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('account', () => {
  it('saves the profile and confirms', async () => {
    api.updateMe.mockResolvedValue({ ...me, name: 'Asha K', phone: '123' });
    draw();
    const name = await screen.findByLabelText('Name');
    await userEvent.clear(name);
    await userEvent.type(name, 'Asha K');
    await userEvent.type(screen.getByLabelText(/Phone/), '123');
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(api.updateMe).toHaveBeenCalledWith({ name: 'Asha K', phone: '123' });
  });

  it('shows plain data explanation', async () => {
    draw();
    expect(await screen.findByText(/deleted 30 days after the group closes/)).toBeTruthy();
    expect(screen.getByText(/Nobody can list who is matched/)).toBeTruthy();
  });

  it('keeps delete disabled until the email matches, then deletes, signs out and goes home', async () => {
    api.deleteAccount.mockResolvedValue(undefined);
    draw();
    const btn = await screen.findByRole('button', { name: 'Delete my account' });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(screen.getByLabelText(/to confirm/), 'asha@example.com');
    expect((btn as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(btn);
    expect(await screen.findByText('home')).toBeTruthy();
    expect(api.deleteAccount).toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  it('shows an error and stays when delete fails', async () => {
    api.deleteAccount.mockRejectedValue(new Error('x'));
    draw();
    await userEvent.type(await screen.findByLabelText(/to confirm/), 'asha@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Delete my account' }));
    expect(await screen.findByText(/could not delete/)).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('shows a load error with retry', async () => {
    api.getMe.mockRejectedValueOnce(new Error('x'));
    draw();
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByLabelText('Name')).toBeTruthy());
  });
  it('saves a birthday from month and day selects', async () => {
    api.updateMe.mockResolvedValue({ ...me, birthday: '03-07' });
    draw();
    await userEvent.selectOptions(await screen.findByLabelText('Month'), '03');
    await userEvent.selectOptions(screen.getByLabelText('Day'), '07');
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    await waitFor(() => expect(api.updateMe).toHaveBeenCalledWith({ name: 'Asha', birthday: '03-07' }));
  });
});
