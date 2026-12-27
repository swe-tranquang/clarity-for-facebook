import type { FilterKey } from '@/types/settings.types';

export interface Filter {
  key: FilterKey;
  label: string;
  beta?: boolean;
  hint?: string;
}

export const GROUPS: { title: string; filters: Filter[] }[] = [
  {
    title: 'groupAds',
    filters: [
      { key: 'removeSponsored', label: 'sponsored' },
      { key: 'removeRightColumnAds', label: 'rightColumn', beta: true },
      { key: 'removeMarketplace', label: 'marketplace', beta: true },
      { key: 'removeSearchAds', label: 'searchAds', beta: true },
    ],
  },
  {
    title: 'groupFeed',
    filters: [
      { key: 'removeSuggested', label: 'suggested' },
      { key: 'removeStories', label: 'stories' },
    ],
  },
  {
    title: 'groupGroups',
    filters: [
      { key: 'removeUnjoinedGroups', label: 'unjoinedGroups' },
      { key: 'removeGroupSuggestions', label: 'groups' },
    ],
  },
  {
    title: 'groupFriends',
    filters: [
      { key: 'removePeopleYouMayKnow', label: 'people' },
      { key: 'removeFriendRequests', label: 'friendRequests' },
    ],
  },
  {
    title: 'groupReels',
    filters: [
      { key: 'removeReels', label: 'reels' },
      { key: 'blockReelsPage', label: 'blockReels', hint: 'blockReelsHint' },
    ],
  },
];

// Options few people change; folded away unless one is on.
export const MORE: Filter[] = [
  { key: 'cleanLinks', label: 'cleanLinks', hint: 'cleanLinksHint' },
  { key: 'hideMetaAI', label: 'metaAI' },
];
