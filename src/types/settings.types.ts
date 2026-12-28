export type FilterKey =
  | 'removeStories'
  | 'removeReels'
  | 'removeSponsored'
  | 'removeSuggested'
  | 'removePeopleYouMayKnow'
  | 'removeGroupSuggestions'
  | 'removeMarketplace'
  | 'removeSearchAds'
  | 'removeRightColumnAds'
  | 'removeUnjoinedGroups'
  | 'removeFriendRequests'
  | 'blockReelsPage'
  | 'hideMetaAI'
  | 'cleanLinks';

export type FeatureKey = 'cleanMode' | FilterKey;

export type HiddenReason = FilterKey | 'mutedWord';

export type ExtensionSettings = Record<FeatureKey, boolean> & {
  revealHidden: boolean;
  mutedWords: string[];
  lastUpdated: number;
};

export type HiddenCounts = Partial<Record<HiddenReason, number>>;

export interface ExportData {
  version: string;
  exportDate: number;
  settings: ExtensionSettings;
}

/** popup -> content script, answered with TabStats */
export const GET_STATS = 'GET_STATS';

export interface TabStats {
  counts: HiddenCounts;
  total: number;
  feedFound: boolean;
  /** Units hidden on this device since `since` (ms since the epoch). */
  allTime: number;
  since: number;
  /** False when the page's language has no word for "Ad", so ads may be missed. */
  languageSupported: boolean;
}
