// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockSession, renderAt, state } from '../helpers';

vi.mock('../../../src/app/session', () => mockSession());
import Pods from '../../../src/features/pods';
import { ReportBlockMenu } from '../../../src/features/pods/ReportBlockMenu';

const pod = { id: 'p1', occasion: 'Christmas', band: '500-1000', currency: 'INR', memberCount: 2, capacity: 4, minToStart: 3, note: 'Draw starts after the pod fills', joined: false };
const api = { listPods: vi.fn(), joinPod: vi.fn(), leavePod: vi.fn(), reportMember: vi.fn(), blockMember: vi.fn() };
beforeEach(() => { Object.values(api).forEach((f) => f.mockReset()); state.api = api; api.listPods.mockResolvedValue([pod]); });
afterEach(cleanup);

describe('Pods', () => {
  it('lists pods and filters by band', async () => {
    renderAt(<Pods />, '/pods');
    expect(await screen.findByText('2 of 4 joined')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '500 to 1,000' }));
    await waitFor(() => expect(api.listPods).toHaveBeenLastCalledWith({ band: '500-1000' }));
  });
  it('joins and navigates to the group', async () => {
    api.joinPod.mockResolvedValue({ podId: 'p1', groupId: 'g9' });
    renderAt(<Pods />, '/pods');
    await userEvent.click(await screen.findByRole('button', { name: 'Join Christmas pod' }));
    await userEvent.click(screen.getByRole('button', { name: 'Join pod' }));
    expect(await screen.findByText('Enter a display name.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Display name'), 'Sam');
    await userEvent.type(screen.getByLabelText('Address'), 'Locker 4');
    await userEvent.click(screen.getByRole('button', { name: 'Join pod' }));
    await waitFor(() => expect(api.joinPod).toHaveBeenCalledWith('p1', { displayName: 'Sam', address: 'Locker 4' }));
    expect(await screen.findByTestId('loc')).toHaveTextContent('/groups/g9');
  });
  it('leaves a joined pod', async () => {
    api.listPods.mockResolvedValue([{ ...pod, joined: true }]);
    api.leavePod.mockResolvedValue(undefined);
    renderAt(<Pods />, '/pods');
    await userEvent.click(await screen.findByRole('button', { name: 'Leave Christmas pod' }));
    await waitFor(() => expect(api.leavePod).toHaveBeenCalledWith('p1'));
  });
  it('shows empty and error states', async () => {
    api.listPods.mockResolvedValueOnce([]);
    renderAt(<Pods />, '/pods');
    expect(await screen.findByText('No open pods here yet')).toBeInTheDocument();
    cleanup();
    api.listPods.mockRejectedValueOnce(new Error('Down'));
    renderAt(<Pods />, '/pods');
    expect(await screen.findByText('Down')).toBeInTheDocument();
  });
});

describe('ReportBlockMenu', () => {
  const members = [{ userId: 'u2', displayName: 'Alex' }];
  it('reports with a reason', async () => {
    api.reportMember.mockResolvedValue(undefined);
    const onDone = vi.fn();
    renderAt(<ReportBlockMenu groupId="g1" members={members} onDone={onDone} />, '/x');
    await userEvent.selectOptions(screen.getByLabelText('Person'), 'u2');
    await userEvent.type(screen.getByLabelText('Reason'), 'Rude');
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() => expect(api.reportMember).toHaveBeenCalledWith('g1', 'u2', 'Rude'));
    expect(onDone).toHaveBeenCalled();
  });
  it('asks to confirm before blocking', async () => {
    api.blockMember.mockResolvedValue(undefined);
    renderAt(<ReportBlockMenu groupId="g1" members={members} onDone={() => {}} />, '/x');
    await userEvent.selectOptions(screen.getByLabelText('Person'), 'u2');
    await userEvent.click(screen.getByLabelText('Block'));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText(/will not be paired/)).toBeInTheDocument();
    expect(api.blockMember).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, block' }));
    await waitFor(() => expect(api.blockMember).toHaveBeenCalledWith('g1', 'u2'));
  });
});
