// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SantaApi } from '../../../src/api/contract';
import type { Dashboard, GroupDetail } from '../../../src/domain/types';

const h = vi.hoisted(() => ({ api: {} as Record<string, unknown>, session: { userId: 'u1', email: 'a@b.c', name: 'Asha' } as unknown }));
vi.mock('../../../src/app/session', () => ({
  useApi: () => h.api,
  useSession: () => ({ api: h.api, session: h.session, ready: true, refresh: async () => {} }),
}));

import GroupList from '../../../src/features/groups/GroupList';
import GroupNew from '../../../src/features/groups/GroupNew';
import GroupHome from '../../../src/features/groups/GroupHome';
import Join from '../../../src/features/groups/Join';

const detail = (o: Partial<GroupDetail> = {}): GroupDetail => ({
  id: 'g1', name: 'Office Santa', budgetMin: 500, budgetMax: 1500, currency: 'INR',
  wishlistDeadline: '2026-12-20', drawDate: '2026-12-22', state: 'OPEN', organiserId: 'u1',
  allowReciprocal: false, occasion: 'Christmas', inviteCode: 'ABC123', version: 1,
  memberCount: 3, role: 'organiser', myStatus: 'active', myWishlistDone: false, myAddressDone: false, ...o,
});
const dashboard = (o: Partial<Dashboard> = {}): Dashboard => ({
  group: detail(), drawn: false, offLimits: [],
  members: [
    { userId: 'u1', displayName: 'Asha', status: 'active', wishlistCount: 4 },
    { userId: 'u2', displayName: 'Priya', status: 'active', wishlistCount: 1 },
    { userId: 'u3', displayName: 'Ravi', status: 'active', wishlistCount: 3 },
  ], ...o,
});

function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname}{JSON.stringify(l.state)}</p>; }
function mount(ui: React.ReactNode, path: string, pattern: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes><Route path={pattern} element={ui} /><Route path="*" element={<Where />} /></Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  h.session = { userId: 'u1', email: 'a@b.c', name: 'Asha' };
  h.api = {
    listNotices: vi.fn().mockResolvedValue([]),
    markNoticeRead: vi.fn().mockResolvedValue(undefined),
  } satisfies Partial<SantaApi>;
});
afterEach(cleanup);

describe('GroupList', () => {
  it('shows groups with role and state chips', async () => {
    Object.assign(h.api, { listGroups: vi.fn().mockResolvedValue([{ id: 'g1', name: 'Office', state: 'OPEN', role: 'organiser', memberCount: 4 }]) });
    mount(<GroupList />, '/groups', '/groups');
    expect(await screen.findByText('Office')).toBeInTheDocument();
    expect(screen.getByText('Organiser')).toBeInTheDocument();
    expect(screen.getByText('Open for joining')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create a group' })).toHaveAttribute('href', '/groups/new');
  });
  it('shows an empty state', async () => {
    Object.assign(h.api, { listGroups: vi.fn().mockResolvedValue([]) });
    mount(<GroupList />, '/groups', '/groups');
    expect(await screen.findByText('No groups yet')).toBeInTheDocument();
  });
  it('shows an error with retry', async () => {
    const listGroups = vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValue([]);
    Object.assign(h.api, { listGroups });
    mount(<GroupList />, '/groups', '/groups');
    expect(await screen.findByText(/Offline/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No groups yet')).toBeInTheDocument();
  });
});

describe('GroupNew', () => {
  it('walks the three steps', async () => {
    const createGroup = vi.fn().mockResolvedValue(detail());
    const setOffLimits = vi.fn().mockResolvedValue(undefined);
    Object.assign(h.api, {
      createGroup, setOffLimits,
      inviteMembers: vi.fn().mockResolvedValue({ inviteCode: 'XYZ789', link: 'https://x.test/join/XYZ789' }),
      getDashboard: vi.fn().mockResolvedValue(dashboard()),
    });
    const u = userEvent.setup();
    mount(<GroupNew />, '/groups/new', '/groups/new');
    await u.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Give your group a name.')).toBeInTheDocument();
    expect(createGroup).not.toHaveBeenCalled();

    await u.type(screen.getByLabelText('Group name'), 'Family');
    await u.type(screen.getByLabelText('Lowest gift amount'), '500');
    await u.type(screen.getByLabelText('Highest gift amount'), '1500');
    expect(screen.getByLabelText('Currency')).toHaveValue('INR');
    await u.type(screen.getByLabelText('Wishlists due by'), '2026-12-20');
    await u.type(screen.getByLabelText('Draw date'), '2026-12-22');
    await u.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(createGroup).toHaveBeenCalled());
    expect(createGroup.mock.calls[0][0]).toMatchObject({
      name: 'Family', budgetMin: 500, budgetMax: 1500, currency: 'INR', allowReciprocal: false, organiserParticipates: true,
    });

    await u.type(await screen.findByLabelText('Email addresses'), 'a@x.com, b@x.com');
    await u.click(screen.getByRole('button', { name: 'Create invite' }));
    expect(await screen.findByTestId('invite-code')).toHaveTextContent('XYZ789');
    expect(screen.getByTestId('invite-link')).toHaveTextContent('https://x.test/join/XYZ789');
    await u.click(screen.getByRole('button', { name: 'Continue' }));

    await u.selectOptions(await screen.findByLabelText('First person'), 'u2');
    await u.selectOptions(screen.getByLabelText('Second person'), 'u3');
    await u.click(screen.getByRole('button', { name: 'Add this pair' }));
    expect(screen.getByText('Priya and Ravi')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Save and finish' }));
    await waitFor(() => expect(setOffLimits).toHaveBeenCalledWith('g1', [['u2', 'u3']]));
    expect(await screen.findByTestId('where')).toHaveTextContent('/groups/g1');
  });
  it('rejects bad emails', async () => {
    Object.assign(h.api, { createGroup: vi.fn().mockResolvedValue(detail()), inviteMembers: vi.fn() });
    const u = userEvent.setup();
    mount(<GroupNew />, '/groups/new', '/groups/new');
    await u.type(screen.getByLabelText('Group name'), 'F');
    await u.type(screen.getByLabelText('Lowest gift amount'), '1');
    await u.type(screen.getByLabelText('Highest gift amount'), '2');
    await u.type(screen.getByLabelText('Wishlists due by'), '2026-12-20');
    await u.type(screen.getByLabelText('Draw date'), '2026-12-22');
    await u.click(screen.getByRole('button', { name: 'Continue' }));
    await u.type(await screen.findByLabelText('Email addresses'), 'nope');
    await u.click(screen.getByRole('button', { name: 'Create invite' }));
    expect(await screen.findByText(/do not look like email addresses/)).toBeInTheDocument();
  });
});

describe('GroupHome organiser', () => {
  function setup(extra: Record<string, unknown> = {}, g = detail(), d = dashboard()) {
    Object.assign(h.api, {
      getGroup: vi.fn().mockResolvedValue(g), getDashboard: vi.fn().mockResolvedValue(d),
      getMyMembership: vi.fn().mockResolvedValue(null), ...extra,
    });
    return mount(<GroupHome />, '/groups/g1', '/groups/:id');
  }
  it('shows who joined and who finished, never assignments', async () => {
    setup();
    expect(await screen.findByText('3 joined, 2 finished their wishlist.')).toBeInTheDocument();
    expect(screen.getByText('Wishlist has 1 of 3 items needed')).toBeInTheDocument();
    expect(screen.queryByText(/drew/i, { selector: 'li *' })).toBeNull();
    expect(screen.getByText(/You never see who drew whom/)).toBeInTheDocument();
  });
  it('warns about short wishlists, then runs the draw', async () => {
    const runDraw = vi.fn().mockResolvedValue({ ok: true });
    setup({ runDraw });
    const u = userEvent.setup();
    expect(await screen.findByText(/fewer than 3 items: Priya/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Run the draw' }));
    expect(runDraw).not.toHaveBeenCalled();
    await u.click(screen.getByRole('button', { name: 'Run the draw anyway' }));
    await waitFor(() => expect(runDraw).toHaveBeenCalledWith('g1'));
  });
  it('explains a failed draw in plain words', async () => {
    const runDraw = vi.fn().mockResolvedValue({ ok: false, reason: 'Priya has no one she is allowed to draw.', suggestions: ['Remove one off-limits pair.'] });
    setup({ runDraw }, detail(), dashboard({ members: dashboard().members.map((m) => ({ ...m, wishlistCount: 5 })) }));
    await userEvent.click(await screen.findByRole('button', { name: 'Run the draw' }));
    expect(await screen.findByText('Priya has no one she is allowed to draw.')).toBeInTheDocument();
    expect(screen.getByText('Remove one off-limits pair.')).toBeInTheDocument();
  });
  it('marks a member out after confirming', async () => {
    const markMemberOut = vi.fn().mockResolvedValue(undefined);
    setup({ markMemberOut });
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: 'Mark Priya out' }));
    expect(markMemberOut).not.toHaveBeenCalled();
    await u.click(screen.getByRole('button', { name: /Yes, mark Priya out/ }));
    await waitFor(() => expect(markMemberOut).toHaveBeenCalledWith('g1', 'u2'));
  });
  it('shows out members dimmed with an Out chip and no Mark out button', async () => {
    const d = dashboard();
    d.members[1] = { ...d.members[1], status: 'out' };
    setup({}, detail(), d);
    await screen.findByText('Priya');
    expect(screen.queryByRole('button', { name: 'Mark Priya out' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mark Ravi out' })).toBeInTheDocument();
    const row = screen.getByText('Priya').closest('li')!;
    expect(row).toHaveClass('opacity-60');
    expect(row).toHaveTextContent('Out');
  });
  it('shows an out member only the out state', async () => {
    setup({}, detail({ role: 'participant', myStatus: 'out', state: 'DRAWN' }));
    expect(await screen.findByText('Out of this group', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByTestId('out-state')).toBeInTheDocument();
    expect(screen.queryByText('Member')).not.toBeInTheDocument();
    expect(screen.queryByText('Updates')).not.toBeInTheDocument();
    expect(screen.queryByText(/draw is done/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /wishlist|gift|reveal/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /leave/i })).not.toBeInTheDocument();
  });
  it('saves off-limits pairs from the home page', async () => {
    const setOffLimits = vi.fn().mockResolvedValue(undefined);
    setup({ setOffLimits });
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: 'Off-limits pairs' }));
    await u.selectOptions(screen.getByLabelText('First person'), 'u2');
    await u.selectOptions(screen.getByLabelText('Second person'), 'u3');
    await u.click(screen.getByRole('button', { name: 'Add this pair' }));
    await u.click(screen.getByRole('button', { name: 'Save pairs' }));
    await waitFor(() => expect(setOffLimits).toHaveBeenCalledWith('g1', [['u2', 'u3']]));
  });
  it('shows the invite code', async () => {
    setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Invite people' }));
    expect(screen.getByTestId('invite-code')).toHaveTextContent('ABC123');
  });
  it('after the draw, no draw button and only dates can be edited', async () => {
    setup({}, detail({ state: 'DRAWN', myWishlistDone: true, myAddressDone: true }), dashboard({ drawn: true }));
    const u = userEvent.setup();
    expect(await screen.findByText('The draw is done')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Run the draw/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'See who you drew' })).toHaveAttribute('href', '/groups/g1/reveal');
    await u.click(screen.getByRole('button', { name: 'Edit group' }));
    expect(screen.getByLabelText('Group name')).toBeDisabled();
    expect(screen.getByLabelText('Draw date')).toBeEnabled();
  });
});

describe('GroupHome member', () => {
  const member = (o: Partial<GroupDetail> = {}) => detail({ role: 'participant', organiserId: 'u9', ...o });
  function setup(g: GroupDetail, extra: Record<string, unknown> = {}) {
    Object.assign(h.api, { getGroup: vi.fn().mockResolvedValue(g), getMyMembership: vi.fn().mockResolvedValue(null), ...extra });
    return mount(<GroupHome />, '/groups/g1', '/groups/:id');
  }
  it('lists next steps with links', async () => {
    setup(member());
    expect(await screen.findByText('Add your details and address')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Write my wishlist' })).toHaveAttribute('href', '/groups/g1/wishlist');
    expect(screen.getByText(/Opens after the draw/)).toBeInTheDocument();
    expect(screen.queryByText('Organiser dashboard')).toBeNull();
  });
  it('links to messages and gift once shopping starts', async () => {
    setup(member({ state: 'SHOPPING', myAddressDone: true, myWishlistDone: true }));
    expect(await screen.findByRole('link', { name: 'Anonymous messages' })).toHaveAttribute('href', '/groups/g1/messages');
    expect(screen.getByRole('link', { name: 'Your gift' })).toHaveAttribute('href', '/groups/g1/gift');
  });
  it('lets a member leave before the draw', async () => {
    const leaveGroup = vi.fn().mockResolvedValue(undefined);
    setup(member(), { leaveGroup });
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: 'Leave group' }));
    await u.click(screen.getByRole('button', { name: /Yes, leave/ }));
    await waitFor(() => expect(leaveGroup).toHaveBeenCalledWith('g1'));
  });
  it('hides leave after the draw', async () => {
    setup(member({ state: 'DRAWN' }));
    await screen.findByText('Your next steps');
    expect(screen.queryByRole('button', { name: 'Leave group' })).toBeNull();
  });
  it('marks notices read', async () => {
    const markNoticeRead = vi.fn().mockResolvedValue(undefined);
    setup(member(), {
      markNoticeRead,
      listNotices: vi.fn().mockResolvedValue([{ id: 'n1', groupId: 'g1', kind: 'DRAW_READY', createdAt: '2026-12-22', read: false, text: 'The draw is done.' }]),
    });
    await userEvent.click(await screen.findByRole('button', { name: /Mark as read/ }));
    await waitFor(() => expect(markNoticeRead).toHaveBeenCalledWith('g1', 'n1'));
  });
  it('shows an error state', async () => {
    Object.assign(h.api, { getGroup: vi.fn().mockRejectedValue(new Error('Not found')) });
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    expect(await screen.findByText(/We could not open this group/)).toBeInTheDocument();
  });
});

describe('Join', () => {
  const preview = { groupName: 'Office Santa', budgetMin: 500, budgetMax: 1500, currency: 'INR', drawDate: '2026-12-22' };
  it('sends signed-out visitors to sign in and remembers the page', async () => {
    h.session = null;
    Object.assign(h.api, { previewInvite: vi.fn().mockResolvedValue(preview) });
    mount(<Join />, '/join/ABC123', '/join/:code');
    expect(await screen.findByText('Office Santa')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in to join' }));
    const where = await screen.findByTestId('where');
    expect(where).toHaveTextContent('/sign-in');
    expect(where).toHaveTextContent('/join/ABC123');
  });
  it('joins, saves details and goes to the group', async () => {
    const joinByCode = vi.fn().mockResolvedValue({ groupId: 'g1' });
    const saveMembership = vi.fn().mockResolvedValue(undefined);
    Object.assign(h.api, { previewInvite: vi.fn().mockResolvedValue(preview), joinByCode, saveMembership });
    const u = userEvent.setup();
    mount(<Join />, '/join/ABC123', '/join/:code');
    await u.click(await screen.findByRole('button', { name: 'Join this group' }));
    expect(joinByCode).toHaveBeenCalledWith('ABC123');
    const name = await screen.findByLabelText('Name shown to the group');
    expect(name).toHaveValue('Asha');
    await u.click(screen.getByRole('button', { name: 'Save and go to the group' }));
    expect(await screen.findByText('Add the address where your gift should be sent.')).toBeInTheDocument();
    await u.type(screen.getByLabelText('Delivery address'), '12 Park Road');
    await u.click(screen.getByRole('button', { name: 'Save and go to the group' }));
    await waitFor(() => expect(saveMembership).toHaveBeenCalledWith('g1', { displayName: 'Asha', address: '12 Park Road', phone: undefined }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/groups/g1');
  });
  it('explains an unknown code', async () => {
    Object.assign(h.api, { previewInvite: vi.fn().mockRejectedValue(new Error('nope')) });
    mount(<Join />, '/join/BAD', '/join/:code');
    expect(await screen.findByText('We could not find that invite')).toBeInTheDocument();
  });
});
