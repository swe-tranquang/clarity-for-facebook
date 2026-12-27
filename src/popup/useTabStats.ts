import { useEffect, useState } from 'react';
import browser from 'webextension-polyfill';
import { GET_STATS, type TabStats } from '@/types/settings.types';

export type Stats = TabStats & { allTime?: number; since?: number; languageSupported?: boolean };

async function readStats(): Promise<Stats | null> {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) return null;
    const stats = (await browser.tabs.sendMessage(tab.id, { type: GET_STATS })) as Stats | undefined;
    return stats?.counts ? stats : null;
  } catch {
    return null;
  }
}

/** undefined while asking, null when the tab does not answer */
export function useTabStats(): Stats | null | undefined {
  const [stats, setStats] = useState<Stats | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    let timer: number;
    const poll = async () => {
      const next = await readStats();
      if (!alive) return;
      setStats(next);
      timer = window.setTimeout(poll, 800);
    };
    poll();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, []);

  return stats;
}
