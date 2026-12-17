// @vitest-environment jsdom
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockSession, renderAt, state } from '../helpers';

vi.mock('../../../src/app/session', () => mockSession());

import SignIn from '../../../src/features/auth/SignIn';
import SignUp from '../../../src/features/auth/SignUp';
import Verify from '../../../src/features/auth/Verify';
import Reset from '../../../src/features/auth/Reset';

beforeEach(() => { state.api = {}; state.refresh = vi.fn(async () => {}); });
afterEach(cleanup);

describe('SignIn', () => {
  it('shows inline errors and does not call the api when empty', async () => {
    const signIn = vi.fn(); state.api = { signIn };
    renderAt(<SignIn />, '/sign-in');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
    expect(screen.getByText('Enter your password.')).toBeTruthy();
    expect(signIn).not.toHaveBeenCalled();
  });
  it('signs in, refreshes and goes to state.from', async () => {
    const signIn = vi.fn(async () => ({})); state.api = { signIn };
    renderAt(<SignIn />, '/sign-in', { pathname: '/sign-in', state: { from: '/groups/g1' } });
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'secret123');
    await userEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect((screen.getByLabelText('Password') as HTMLInputElement).type).toBe('text');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/groups/g1'));
    expect(signIn).toHaveBeenCalledWith('a@b.co', 'secret123');
    expect(state.refresh).toHaveBeenCalled();
  });
  it('shows the api error', async () => {
    state.api = { signIn: vi.fn(async () => { throw new Error('Wrong password'); }) };
    renderAt(<SignIn />, '/sign-in');
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Wrong password');
  });
  it('has two use cards in the side panel', () => {
    renderAt(<SignIn />, '/sign-in');
    const panel = screen.getByRole('complementary', { hidden: true });
    expect(panel.querySelectorAll('h2').length).toBe(2);
  });
});

describe('SignUp', () => {
  it('rejects a short password', async () => {
    const signUp = vi.fn(); state.api = { signUp };
    renderAt(<SignUp />, '/sign-up');
    await userEvent.type(screen.getByLabelText('Name'), 'Ana');
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByText('Use at least 8 characters.', { selector: '[role=alert]' })).toBeTruthy();
    expect(signUp).not.toHaveBeenCalled();
  });
  it('goes to verify with the email', async () => {
    const signUp = vi.fn(async () => ({ needsVerification: true })); state.api = { signUp };
    renderAt(<SignUp />, '/sign-up');
    await userEvent.type(screen.getByLabelText('Name'), 'Ana');
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'longenough');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/verify?email=a%40b.co'));
  });
});

describe('Verify', () => {
  it('shows the demo hint outside http mode and confirms a 6-digit code', async () => {
    const confirmSignUp = vi.fn(async () => {}); state.api = { confirmSignUp };
    renderAt(<Verify />, '/verify', '/verify?email=a%40b.co');
    expect(screen.getByText(/123456/)).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Confirmation code'), '123');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(screen.getByText('Enter the 6-digit code.')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Confirmation code'), '456');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(confirmSignUp).toHaveBeenCalledWith('a@b.co', '123456'));
  });
  it('hides the hint in http mode', () => {
    vi.stubEnv('VITE_API_MODE', 'http');
    renderAt(<Verify />, '/verify', '/verify?email=a%40b.co');
    expect(screen.queryByText(/123456/)).toBeNull();
    vi.unstubAllEnvs();
  });
});

describe('Reset', () => {
  it('requests a code, then sets a new password', async () => {
    const requestPasswordReset = vi.fn(async () => {});
    const confirmPasswordReset = vi.fn(async () => {});
    state.api = { requestPasswordReset, confirmPasswordReset };
    renderAt(<Reset />, '/reset');
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await userEvent.type(await screen.findByLabelText('Confirmation code'), '123456');
    await userEvent.type(screen.getByLabelText('New password'), 'newpass123');
    await userEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    await waitFor(() => expect(confirmPasswordReset).toHaveBeenCalledWith('a@b.co', '123456', 'newpass123'));
    expect(requestPasswordReset).toHaveBeenCalledWith('a@b.co');
  });
});

describe('join flow return path', () => {
  it('carries /join/CODE through sign up, verify and sign in', async () => {
    state.api = {
      signUp: vi.fn(async () => ({})), confirmSignUp: vi.fn(async () => ({})), signIn: vi.fn(async () => ({})),
    };
    const { unmount } = renderAt(<SignUp />, '/sign-up', { pathname: '/sign-up', state: { from: '/join/ABC' } });
    await userEvent.type(screen.getByLabelText('Name'), 'Ann');
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'secret123');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/verify?email=a%40b.co&next=%2Fjoin%2FABC'));
    unmount();
    const v = renderAt(<Verify />, '/verify', '/verify?email=a%40b.co&next=%2Fjoin%2FABC');
    await userEvent.type(screen.getByLabelText('Confirmation code'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/sign-in'));
    v.unmount();
    renderAt(<SignIn />, '/sign-in', { pathname: '/sign-in', state: { from: '/join/ABC' } });
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'secret123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/join/ABC'));
  });
  it('ignores unsafe next values', async () => {
    state.api = { signIn: vi.fn(async () => ({})) };
    renderAt(<SignIn />, '/sign-in', { pathname: '/sign-in', state: { from: '//evil.com' } });
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'secret123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/groups'));
  });
});
