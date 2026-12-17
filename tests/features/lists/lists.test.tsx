// @vitest-environment jsdom
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockSession, renderAt, state } from '../helpers';

vi.mock('../../../src/app/session', () => mockSession());
import MyLists from '../../../src/features/lists';
import ListEdit from '../../../src/features/lists/ListEdit';
import Following from '../../../src/features/lists/Following';
import SharedList from '../../../src/features/lists/SharedList';
import Guides from '../../../src/features/lists/Guides';

const list = { id: 'l1', title: 'Birthday ideas', theme: 'birthday', visibility: 'link', shareCode: 'abc123', items: [{ id: 'i1', title: 'Book' }], updatedAt: '2026-01-01' };
const api = {
  listMyWishlists: vi.fn(), saveMyWishlist: vi.fn(), deleteMyWishlist: vi.fn(), searchProducts: vi.fn(),
  viewSharedWishlist: vi.fn(), followWishlist: vi.fn(), unfollowWishlist: vi.fn(), listFollowing: vi.fn(),
  getFollowedWishlist: vi.fn(), upcomingBirthdays: vi.fn(), getGiftGuides: vi.fn(),
};
beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  state.api = api; state.session = { userId: 'u1', email: 'a@b.c', name: 'Ann' };
});
afterEach(cleanup);

describe('my lists', () => {
  it('shows empty state', async () => {
    api.listMyWishlists.mockResolvedValue([]);
    renderAt(<MyLists />, '/lists');
    expect(await screen.findByText('No lists yet')).toBeTruthy();
  });
  it('copies the share link', async () => {
    api.listMyWishlists.mockResolvedValue([list]);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderAt(<MyLists />, '/lists');
    await userEvent.click(await screen.findByRole('button', { name: 'Share Birthday ideas' }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/s/abc123`);
  });
});

describe('list editor', () => {
  it('requires a title, then saves and warns when dirty', async () => {
    api.saveMyWishlist.mockResolvedValue({ ...list, id: 'new' });
    renderAt(<ListEdit />, '/lists/new');
    await userEvent.click(screen.getByRole('button', { name: 'Save list' }));
    expect(await screen.findByText('Give your list a title.')).toBeTruthy();
    expect(api.saveMyWishlist).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText('Title'), 'Mine');
    expect(screen.getByText(/unsaved changes/i)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Save list' }));
    await waitFor(() => expect(api.saveMyWishlist).toHaveBeenCalledWith(expect.objectContaining({ title: 'Mine', visibility: 'private' })));
  });
  it('adds a sample product and deletes after confirm', async () => {
    api.listMyWishlists.mockResolvedValue([list]);
    api.searchProducts.mockResolvedValue([{ id: 'p1', title: 'Lamp', price: 10, currency: 'INR', sample: true }]);
    api.deleteMyWishlist.mockResolvedValue(undefined);
    renderAt(<ListEdit />, '/lists/:id', '/lists/l1');
    await screen.findByDisplayValue('Birthday ideas');
    await userEvent.type(screen.getByLabelText('Search'), 'lamp');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Sample data')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Add to list: Lamp' }));
    expect(screen.getByText('Item 2')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Delete list' }));
    await userEvent.click(screen.getByRole('button', { name: 'Yes, delete list' }));
    await waitFor(() => expect(api.deleteMyWishlist).toHaveBeenCalledWith('l1'));
  });
});

describe('shared list', () => {
  const view = { ownerName: 'Ann Lee', following: false, list: { id: 'l1', title: 'Wishes', theme: 'kids', shareCode: 'abc', items: [
    { id: 'a', title: 'Safe', link: 'https://x.com/a' }, { id: 'b', title: 'Bad', link: 'javascript:alert(1)' }] } };
  it('signed out links to sign in and only safe links render', async () => {
    state.session = null;
    api.viewSharedWishlist.mockResolvedValue(view);
    renderAt(<SharedList />, '/s/:code', '/s/abc');
    const a = await screen.findByRole('link', { name: 'Follow this list' });
    expect(a.getAttribute('href')).toBe('/sign-in?next=%2Fs%2Fabc');
    expect(screen.getByText(/A list from Ann\./)).toBeTruthy();
    const ext = screen.getAllByRole('link').filter((l) => l.getAttribute('target') === '_blank');
    expect(ext).toHaveLength(1);
    expect(ext[0].getAttribute('rel')).toBe('noopener noreferrer');
  });
  it('follows when signed in', async () => {
    api.viewSharedWishlist.mockResolvedValue(view);
    api.followWishlist.mockResolvedValue(undefined);
    renderAt(<SharedList />, '/s/:code', '/s/abc');
    await userEvent.click(await screen.findByRole('button', { name: 'Follow this list' }));
    expect(api.followWishlist).toHaveBeenCalledWith('abc');
    expect(await screen.findByRole('button', { name: 'Unfollow this list' })).toBeTruthy();
  });
});

describe('following', () => {
  it('shows birthdays, opens and unfollows', async () => {
    api.listFollowing.mockResolvedValue([{ id: 'l9', ownerName: 'Bo', title: 'Bo list', theme: 'general', itemCount: 1, shareCode: 'z' }]);
    api.upcomingBirthdays.mockResolvedValue([{ ownerName: 'Bo', birthday: '12-25', daysAway: 8, listId: 'l9' }]);
    api.getFollowedWishlist.mockResolvedValue({ ownerName: 'Bo', following: true, list: { id: 'l9', title: 'Bo list', theme: 'general', shareCode: 'z', items: [{ id: 'q', title: 'Socks' }] } });
    api.unfollowWishlist.mockResolvedValue(undefined);
    renderAt(<Following />, '/following');
    expect(await screen.findByText(/December 25/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Open Bo list' }));
    expect(await screen.findByText('Socks')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Unfollow Bo list' }));
    await waitFor(() => expect(api.unfollowWishlist).toHaveBeenCalledWith('l9'));
    expect(await screen.findByText(/not following any lists/)).toBeTruthy();
  });
});

describe('guides', () => {
  it('adds a product to a chosen list', async () => {
    api.getGiftGuides.mockResolvedValue([{ id: 'g', title: 'Cozy', blurb: 'Warm things', products: [{ id: 'p', title: 'Blanket', price: 20, currency: 'INR', sample: true }] }]);
    api.listMyWishlists.mockResolvedValue([list]);
    api.saveMyWishlist.mockResolvedValue({ ...list, items: [...list.items, { id: 'n', title: 'Blanket' }] });
    renderAt(<Guides />, '/guides');
    expect(await screen.findByText('Sample data')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Add to a list: Blanket' }));
    await userEvent.selectOptions(screen.getByLabelText('Choose a list'), 'l1');
    await userEvent.click(screen.getByRole('button', { name: 'Add to list' }));
    await waitFor(() => expect(api.saveMyWishlist).toHaveBeenCalledWith(expect.objectContaining({ id: 'l1', items: expect.arrayContaining([expect.objectContaining({ title: 'Blanket' })]) })));
  });
});

describe('sharing a list', () => {
  afterEach(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); });
  it('uses the share sheet when available', async () => {
    api.listMyWishlists.mockResolvedValue([list]);
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    renderAt(<MyLists />, '/lists');
    await userEvent.click(await screen.findByRole('button', { name: 'Share Birthday ideas' }));
    expect(share).toHaveBeenCalledWith({ title: 'Birthday ideas', text: 'Here is my wish list, Birthday ideas:', url: `${window.location.origin}/s/abc123` });
  });
  it('offers WhatsApp, email and text links otherwise', async () => {
    api.listMyWishlists.mockResolvedValue([list]);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
    renderAt(<MyLists />, '/lists');
    await userEvent.click(await screen.findByRole('button', { name: 'Share Birthday ideas' }));
    const wa = screen.getByRole('link', { name: 'WhatsApp' });
    expect(wa.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/\?text=Here%20is%20my%20wish%20list/);
    expect(wa.getAttribute('rel')).toContain('noopener');
    expect(screen.getByRole('link', { name: 'Email' }).getAttribute('href')).toMatch(/^mailto:\?subject=Birthday%20ideas&body=/);
    expect(screen.getByRole('link', { name: 'Text message' }).getAttribute('href')).toMatch(/^sms:\?&body=/);
  });
});
