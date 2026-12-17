import type { Impl } from './router';
import { createGroup, getDashboard, listMembers, getGroup, inviteMembers, joinByCode, listGroups, previewInvite, setOffLimits, updateGroup } from './services/groups';
import { cancelOrder, confirmDelivery, getGift, getReceivedGift, savePurchase, saveProof } from './services/gifts';
import { getMyMembership, leaveGroup, saveMembership } from './services/members';
import { listMessages, muteThread, reportMessage, sendMessage, sendNudge, thankYou } from './services/messages';
import { getIdeas } from './services/ideas';
import { closeGroup, startNextRound } from './services/lifecycle';
import { getPreferences, savePreferences } from './services/preferences';
import { joinPod, leavePod, listPods } from './services/pods';
import { blockUser, reportUser } from './services/safety';
import { getMe, updateMe } from './services/profile';
import { searchGroupProducts, searchProducts } from './services/products';
import { getReveal, listNotices, markNoticeRead } from './services/reveal';
import { createMyWishlist, deleteMyWishlist, followWishlist, getFollowed, getGiftGuides, listFollowing, listMyWishlists, unfollowWishlist, updateMyWishlist, upcomingBirthdays, viewShared, viewSharedPublic } from './services/personal';
import { getSantaReveal, getTurnOrder, listActivity, postAnnouncement, setTurnOrder } from './services/exchange';
import { getWishlist, saveWishlist } from './services/wishlist';

/** Routes for the `api` lambda. Does not import the draw or repair engines. */
export const API_IMPLEMENTATIONS: Record<string, Impl> = {
  getMe, updateMe, createGroup, listGroups, getGroup, updateGroup, inviteMembers, joinByCode, previewInvite,
  saveMembership, getMyMembership, leaveGroup, setOffLimits, getDashboard, getWishlist, saveWishlist,
  searchProducts, searchGroupProducts, getReveal, listNotices, markNoticeRead,
  listMessages, sendMessage, reportMessage, sendNudge, thankYou, getGift, savePurchase, saveProof, cancelOrder,
  getReceivedGift, confirmDelivery,
  // Release 3
  listMembers, getPreferences, savePreferences, closeGroup, startNextRound, muteThread, listPods, joinPod, leavePod, reportUser, blockUser, getIdeas,
  // Phase A
  listMyWishlists, createMyWishlist, updateMyWishlist, deleteMyWishlist, viewSharedPublic, viewShared, followWishlist, unfollowWishlist,
  listFollowing, getFollowed, upcomingBirthdays, getGiftGuides,
  // Phase B
  listActivity, postAnnouncement, setTurnOrder, getTurnOrder, getSantaReveal,
};
