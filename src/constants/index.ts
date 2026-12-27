import type { ExtensionSettings } from '@/types';

export const EXTENSION_VERSION = __VERSION__;

export const STORAGE_KEYS = { SETTINGS: 'clarity_settings', TOTAL: 'clarity_total' } as const;

export const DEFAULT_SETTINGS: ExtensionSettings = {
  cleanMode: true,
  removeStories: true,
  removeReels: true,
  removeSponsored: true,
  removeSuggested: true,
  removePeopleYouMayKnow: true,
  removeGroupSuggestions: true,
  removeMarketplace: true,
  removeSearchAds: true,
  removeRightColumnAds: true,
  removeUnjoinedGroups: true,
  removeFriendRequests: false,
  blockReelsPage: false,
  hideMetaAI: false,
  cleanLinks: false,
  revealHidden: false,
  mutedWords: [],
  lastUpdated: 0,
};
