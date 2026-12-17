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

vi.mock('../../../src/features/pods/ReportBlockMenu', () => ({
  default: (p: { groupId: string; members: Array<{ displayName: string }> }) => (
    <div data-testid="report-menu">{p.groupId}:{p.members.map((m) => m.displayName).join(',')}</div>
  ),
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
      name: 'Family', budgetMin: 500, budgetMax: 1500, currency: 'INR', allowReciprocal: false, organiserParticipates: true, matchMode: 'random',
    });

    await u.type(await screen.findByLabelText('Email addresses'), 'a@x.com, b@x.com');
    await u.click(screen.getByRole('button', { name: 'Create invite' }));
    expect(await screen.findByTestId('invite-code')).toHaveTextContent('XYZ789');
    expect(screen.getByTestId('invite-link')).toHaveTextContent('https://x.test/join/XYZ789');
    expect(screen.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toContain('wa.me');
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

describe('Release 3 groups', () => {
  const lite = [{ userId: 'u1', displayName: 'Asha' }, { userId: 'u2', displayName: 'Priya' }, { userId: 'u3', displayName: 'Ravi' }];
  const member = (o: Partial<GroupDetail> = {}) => detail({ role: 'participant', organiserId: 'u9', ...o });

  it('creates a choose-your-Santa group', async () => {
    const createGroup = vi.fn().mockResolvedValue(detail());
    Object.assign(h.api, { createGroup });
    const u = userEvent.setup();
    mount(<GroupNew />, '/groups/new', '/groups/new');
    expect(screen.getByRole('radio', { name: /Random/ })).toBeChecked();
    await u.click(screen.getByRole('radio', { name: /Choose your Secret Santa/ }));
    await u.type(screen.getByLabelText('Group name'), 'Family');
    await u.type(screen.getByLabelText('Lowest gift amount'), '500');
    await u.type(screen.getByLabelText('Highest gift amount'), '1500');
    await u.type(screen.getByLabelText('Wishlists due by'), '2026-12-20');
    await u.type(screen.getByLabelText('Draw date'), '2026-12-22');
    await u.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(createGroup.mock.calls[0][0]).toMatchObject({ matchMode: 'choose' }));
  });

  it('lets a member save up to 3 wishes', async () => {
    const savePreferences = vi.fn().mockResolvedValue(undefined);
    Object.assign(h.api, {
      getGroup: vi.fn().mockResolvedValue(member({ matchMode: 'choose' })), getMyMembership: vi.fn().mockResolvedValue(null),
      listMembers: vi.fn().mockResolvedValue(lite), getPreferences: vi.fn().mockResolvedValue({ wantToGive: ['u3'] }), savePreferences,
    });
    const u = userEvent.setup();
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    expect(await screen.findByText(/wish, not a promise/)).toBeInTheDocument();
    expect(await screen.findByText('1. Ravi')).toBeInTheDocument();
    await u.selectOptions(await screen.findByLabelText('Add a person'), 'u2');
    await u.click(await screen.findByRole('button', { name: 'Move Priya up' }));
    await u.click(screen.getByRole('button', { name: 'Save my wishes' }));
    await waitFor(() => expect(savePreferences).toHaveBeenCalledWith('g1', { wantToGive: ['u2', 'u3'] }));
  });

  it('hides preferences in random mode', async () => {
    Object.assign(h.api, { getGroup: vi.fn().mockResolvedValue(member()), getMyMembership: vi.fn().mockResolvedValue(null) });
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    await screen.findByText('Your next steps');
    expect(screen.queryByText('Who would you like to give to?')).not.toBeInTheDocument();
  });

  it('closes a group after confirming', async () => {
    const closeGroup = vi.fn().mockResolvedValue(undefined);
    Object.assign(h.api, { getGroup: vi.fn().mockResolvedValue(detail({ state: 'DELIVERED' })), getDashboard: vi.fn().mockResolvedValue(dashboard()), getMyMembership: vi.fn().mockResolvedValue(null), closeGroup });
    const u = userEvent.setup();
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    await u.click(await screen.findByRole('button', { name: 'Close group' }));
    expect(screen.getByText(/deleted 30 days later/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: /Yes, close/ }));
    await waitFor(() => expect(closeGroup).toHaveBeenCalledWith('g1'));
  });

  it('starts a new round and goes to the new group', async () => {
    const startNextRound = vi.fn().mockResolvedValue({ groupId: 'g2' });
    Object.assign(h.api, { getGroup: vi.fn().mockResolvedValue(detail({ state: 'CLOSED' })), getDashboard: vi.fn().mockResolvedValue(dashboard()), getMyMembership: vi.fn().mockResolvedValue(null), startNextRound });
    const u = userEvent.setup();
    mount(<GroupHome />, '/groups/g1', '/groups/g1');
    await u.click(await screen.findByRole('button', { name: 'Start a new round' }));
    expect(screen.getByText(/pairings are avoided/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Start the new round' }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/groups/g2');
  });

  it('offers new round only after delivery', async () => {
    Object.assign(h.api, { getGroup: vi.fn().mockResolvedValue(detail()), getDashboard: vi.fn().mockResolvedValue(dashboard()), getMyMembership: vi.fn().mockResolvedValue(null) });
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    await screen.findByRole('button', { name: 'Close group' });
    expect(screen.queryByRole('button', { name: 'Start a new round' })).not.toBeInTheDocument();
  });

  it('mutes a reported thread without reading it', async () => {
    const muteThread = vi.fn().mockResolvedValue(undefined);
    Object.assign(h.api, {
      getGroup: vi.fn().mockResolvedValue(detail({ state: 'SHOPPING' })), getMyMembership: vi.fn().mockResolvedValue(null), muteThread,
      getDashboard: vi.fn().mockResolvedValue(dashboard({ drawn: true, reportedThreads: [{ threadId: 't1', reports: 2, muted: false }] })),
    });
    const u = userEvent.setup();
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    expect(await screen.findByText(/2 members reported a conversation. You can mute it without reading it./)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: /Mute reported conversation/ }));
    await waitFor(() => expect(muteThread).toHaveBeenCalledWith('g1', 't1'));
  });

  it('pod groups have no organiser tools and show the report menu', async () => {
    Object.assign(h.api, {
      getGroup: vi.fn().mockResolvedValue(member({ podId: 'p1' })), getMyMembership: vi.fn().mockResolvedValue(null),
      listMembers: vi.fn().mockResolvedValue(lite),
    });
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    expect(await screen.findByText(/This pod runs itself. The draw happens automatically on/)).toBeInTheDocument();
    expect(await screen.findByTestId('report-menu')).toHaveTextContent('g1:Priya,Ravi');
    expect(screen.queryByText('Organiser dashboard')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Leave group' })).not.toBeInTheDocument();
  });

  it('shows reminder and pod ready notices', async () => {
    Object.assign(h.api, {
      getGroup: vi.fn().mockResolvedValue(member()), getMyMembership: vi.fn().mockResolvedValue(null),
      listNotices: vi.fn().mockResolvedValue([
        { id: 'n1', groupId: 'g1', kind: 'REMINDER', createdAt: '2026-12-10', read: false, text: 'Wishlists are due soon.' },
        { id: 'n2', groupId: 'g1', kind: 'POD_READY', createdAt: '2026-12-11', read: false, text: 'Your pod is full.' },
      ]),
    });
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    expect(await screen.findByText('Wishlists are due soon.')).toBeInTheDocument();
    expect(screen.getByText('Reminder')).toBeInTheDocument();
    expect(screen.getByText('Your pod is ready')).toBeInTheDocument();
  });
});

describe('Phase B: exchange types, turn order, reveal, activity', () => {
  const fillBasics = async (u: ReturnType<typeof userEvent.setup>) => {
    await u.type(screen.getByLabelText('Group name'), 'Family');
    await u.type(screen.getByLabelText('Lowest gift amount'), '500');
    await u.type(screen.getByLabelText('Highest gift amount'), '1500');
    await u.type(screen.getByLabelText('Wishlists due by'), '2026-12-20');
    await u.type(screen.getByLabelText('Draw date'), '2026-12-22');
  };
  const quiet = () => ({ listActivity: vi.fn().mockResolvedValue([]), getDashboard: vi.fn().mockResolvedValue(dashboard()) });

  it('creates a white elephant group with a steal limit and no match mode', async () => {
    const createGroup = vi.fn().mockResolvedValue(detail());
    Object.assign(h.api, { createGroup });
    const u = userEvent.setup();
    mount(<GroupNew />, '/groups/new', '/groups/new');
    expect(screen.getByLabelText(/Let people see who their Secret Santa was/)).not.toBeChecked();
    await u.click(screen.getByRole('radio', { name: /White elephant/ }));
    expect(screen.queryByRole('radio', { name: /Random/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Let people see who/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Steal limit')).toHaveValue('3');
    await u.selectOptions(screen.getByLabelText('Steal limit'), '5');
    await fillBasics(u);
    await u.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(createGroup.mock.calls[0][0]).toMatchObject({ exchangeType: 'white-elephant', stealLimit: 5, occasion: 'christmas' }));
    expect(createGroup.mock.calls[0][0]).not.toHaveProperty('matchMode');
    await u.click(await screen.findByRole('button', { name: 'Show invite code and link' }));
    await u.click(screen.getAllByRole('button', { name: 'Continue' })[0]!);
    expect(await screen.findByTestId('where')).toHaveTextContent('/groups/g1');
  });

  it('uses occasion wording and sends reveal choice', async () => {
    const createGroup = vi.fn().mockResolvedValue(detail());
    Object.assign(h.api, { createGroup });
    const u = userEvent.setup();
    mount(<GroupNew />, '/groups/new', '/groups/new');
    await u.selectOptions(screen.getByLabelText('Occasion'), 'hanukkah');
    expect(screen.getByRole('radio', { name: /Choose your Hanukkah Harry/ })).toBeInTheDocument();
    await u.click(screen.getByLabelText(/Let people see who their Hanukkah Harry was/));
    await fillBasics(u);
    await u.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(createGroup.mock.calls[0][0]).toMatchObject({ occasion: 'hanukkah', exchangeType: 'secret-santa', revealAfterExchange: true, matchMode: 'random' }));
  });

  it('white elephant: organiser sets the turn order and sees no draw or gift links', async () => {
    const getTurnOrder = vi.fn()
      .mockResolvedValueOnce({ set: false, order: [], stealLimit: 2 })
      .mockResolvedValue({ set: true, stealLimit: 2, myPosition: 2, order: [
        { position: 1, userId: 'u2', displayName: 'Priya' }, { position: 2, userId: 'u1', displayName: 'Asha' }, { position: 3, userId: 'u3', displayName: 'Ravi' }] });
    const setTurnOrder = vi.fn().mockResolvedValue({});
    Object.assign(h.api, quiet(), { getTurnOrder, setTurnOrder,
      getGroup: vi.fn().mockResolvedValue(detail({ exchangeType: 'white-elephant', stealLimit: 2, state: 'WISHLISTS' })) });
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    expect(screen.queryByRole('button', { name: 'Run the draw' })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Set the turn order' }));
    await waitFor(() => expect(setTurnOrder).toHaveBeenCalledWith('g1'));
    expect(await screen.findByText('You go 2nd')).toBeInTheDocument();
    expect(screen.getByText(/stolen up to 2 times/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Off-limits pairs' })).not.toBeInTheDocument();
    expect(screen.queryByText('See your person')).not.toBeInTheDocument();
  });

  it('white elephant: a member sees the order and no gift links', async () => {
    Object.assign(h.api, quiet(), {
      getTurnOrder: vi.fn().mockResolvedValue({ set: true, stealLimit: 3, myPosition: 1, order: [
        { position: 1, userId: 'u1', displayName: 'Asha' }, { position: 2, userId: 'u2', displayName: 'Priya' }] }),
      getGroup: vi.fn().mockResolvedValue(detail({ role: 'participant', organiserId: 'u9', exchangeType: 'white-elephant', state: 'SHOPPING' })) });
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    expect(await screen.findByText('You go 1st')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Your gift' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Anonymous messages' })).not.toBeInTheDocument();
  });

  it('reveals the Secret Santa after delivery when allowed', async () => {
    const getSantaReveal = vi.fn().mockResolvedValue({ santaName: 'Ravi' });
    Object.assign(h.api, quiet(), { getSantaReveal,
      getGroup: vi.fn().mockResolvedValue(detail({ role: 'participant', organiserId: 'u9', state: 'DELIVERED', revealAfterExchange: true })) });
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    await userEvent.click(await screen.findByRole('button', { name: 'Reveal my Secret Santa' }));
    expect(await screen.findByText('Your Secret Santa was Ravi.')).toBeInTheDocument();
  });

  it('does not offer the reveal before delivery or when off', async () => {
    Object.assign(h.api, quiet(), {
      getGroup: vi.fn().mockResolvedValue(detail({ role: 'participant', organiserId: 'u9', state: 'SHOPPING', revealAfterExchange: true })) });
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    await screen.findByText('Activity');
    expect(screen.queryByRole('button', { name: /Reveal my/ })).not.toBeInTheDocument();
  });

  it('shows the activity feed newest first with an empty state', async () => {
    const now = Date.now();
    Object.assign(h.api, { getDashboard: vi.fn().mockResolvedValue(dashboard()),
      listActivity: vi.fn().mockResolvedValue([
        { id: 'a1', at: new Date(now - 3 * 3600_000).toISOString(), kind: 'joined', text: 'Priya joined' },
        { id: 'a2', at: new Date(now - 5 * 60_000).toISOString(), kind: 'announcement', text: 'Bring snacks' }]),
      getGroup: vi.fn().mockResolvedValue(detail({ role: 'participant', organiserId: 'u9' })) });
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    const list = await screen.findByRole('list', { name: 'Recent activity' });
    const rows = list.querySelectorAll('li');
    expect(rows[0]).toHaveTextContent('Bring snacks');
    expect(rows[0]).toHaveTextContent('5 minutes ago');
    expect(rows[1]).toHaveTextContent('3 hours ago');
    expect(screen.queryByLabelText('Announcement')).not.toBeInTheDocument();
  });

  it('shows an empty activity state', async () => {
    Object.assign(h.api, quiet(), { getGroup: vi.fn().mockResolvedValue(detail({ role: 'participant', organiserId: 'u9' })) });
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    expect(await screen.findByText('Nothing has happened yet')).toBeInTheDocument();
  });

  it('lets an organiser post an announcement with a counter', async () => {
    const postAnnouncement = vi.fn().mockResolvedValue(undefined);
    Object.assign(h.api, quiet(), { postAnnouncement, getGroup: vi.fn().mockResolvedValue(detail()) });
    mount(<GroupHome />, '/groups/g1', '/groups/:id');
    const u = userEvent.setup();
    const box = await screen.findByLabelText('Announcement');
    expect(box).toHaveAttribute('maxlength', '280');
    await u.type(box, 'Party at 6');
    expect(screen.getByText('10 of 280 characters')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Post announcement' }));
    await waitFor(() => expect(postAnnouncement).toHaveBeenCalledWith('g1', 'Party at 6'));
    expect(await screen.findByText('Announcement posted.')).toBeInTheDocument();
  });
});
