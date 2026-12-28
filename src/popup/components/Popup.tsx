import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StorageService } from '@/utils/storage';
import type { ExtensionSettings } from '@/types/settings.types';
import { GROUPS, MORE, type Filter } from '../filters';
import { t } from '../i18n';
import { SPONSOR_URL } from '../links';
import { useRating } from '../useRating';
import { useTabStats } from '../useTabStats';
import { MasterSwitch } from './MasterSwitch';
import { MutedWords } from './MutedWords';
import { RatingCard } from './RatingCard';
import { SettingsView } from './SettingsView';
import { SwitchRow } from './Switch';

const REPORT_URL = 'https://github.com/swe-tranquang/clarity-for-facebook/issues/new?title=Missed%20ad';
const FRIENDS_URL = 'https://www.facebook.com/?filter=friends&sk=h_chr';

type Change = (settings: ExtensionSettings) => ExtensionSettings;

// Classic scrollbars take width from the list; the stylesheet takes it back out of the right margin.
function fitScrollbar(list: HTMLElement | null) {
  if (!list) return;
  new ResizeObserver(() => document.documentElement.style.setProperty('--scrollbar', `${list.offsetWidth - list.clientWidth}px`)).observe(list);
}

function Brand({ children }: { children?: ReactNode }) {
  return (
    <div className="brand">
      <img src="icons/icon.svg" alt="" width="22" height="22" />
      <h1 dir="ltr">{t('appName')}</h1>
      {children}
    </div>
  );
}

function Total({ count, since }: { count?: number; since?: number }) {
  if (!count || !since) return null;
  const locale = t('langCode');
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(since);
  return <p className="total">{t('allTime', new Intl.NumberFormat(locale).format(count), date)}</p>;
}

export function Popup() {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [view, setView] = useState<'main' | 'settings'>(location.search.includes('settings') ? 'settings' : 'main');
  const [failed, setFailed] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  const confirmed = useRef<ExtensionSettings | null>(null);
  const latest = useRef<ExtensionSettings | null>(null);
  const pending = useRef<Change[]>([]);
  const gear = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  const stats = useTabStats();
  const [more, setMore] = useState<boolean | null>(null);
  const rating = useRating(settings, stats);

  // Unsaved changes stay on top of the last state storage confirmed, and drop off if the save fails.
  const show = (stored = confirmed.current!) => {
    confirmed.current = stored;
    latest.current = pending.current.reduce((settings, change) => change(settings), stored);
    setSettings(latest.current);
  };

  const load = async () => show(await StorageService.getSettings());

  useEffect(() => {
    let alive = true;
    let timer: number;
    const unsubscribe = StorageService.addChangeListener(show);
    // Until a read succeeds nothing is rendered, so nothing can be saved over unread settings.
    const read = async (delay: number) => {
      try {
        const stored = await StorageService.getSettings();
        if (alive) show(stored);
      } catch {
        if (!alive) return;
        setUnreadable(true);
        timer = window.setTimeout(() => read(Math.min(delay * 2, 4000)), delay);
      }
    };
    read(250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (view === 'settings') returning.current = true;
    else if (returning.current) gear.current?.focus();
  }, [view]);

  if (!settings || !rating.ready) {
    return (
      <div className="app">
        <header className="hero">
          <Brand />
          <div className="master-space" />
        </header>
        <main>
          {unreadable && (
            <p role="status" className="notice error">
              {t('retrying')}
            </p>
          )}
        </main>
      </div>
    );
  }

  const save = async (change: Change, write: () => Promise<ExtensionSettings>) => {
    pending.current.push(change);
    show();
    setFailed(false);
    try {
      const saved = await write();
      pending.current.splice(pending.current.indexOf(change), 1);
      show(saved);
    } catch {
      pending.current.splice(pending.current.indexOf(change), 1);
      show();
      setFailed(true);
    }
  };

  const update = (patch: Partial<ExtensionSettings>) =>
    save(
      (current) => ({ ...current, ...patch }),
      () => StorageService.updateSettings(patch)
    );

  const addWord = (word: string) =>
    save(
      (current) => ({ ...current, mutedWords: [...current.mutedWords.filter((w) => w !== word), word] }),
      () => StorageService.addMutedWord(word)
    );

  const removeWord = (word: string) =>
    save(
      (current) => ({ ...current, mutedWords: current.mutedWords.filter((w) => w !== word) }),
      () => StorageService.removeMutedWord(word)
    );

  if (view === 'settings') {
    return (
      <div className="app">
        <SettingsView onReload={load} onBack={() => setView('main')} />
      </div>
    );
  }

  const answerRating = (rate: boolean) => {
    document.querySelector<HTMLElement>('.master')?.focus();
    rating.answer(rate);
  };

  const on = settings.cleanMode;
  const counts = on ? stats?.counts : undefined;
  const value = (filter: Filter) => !!settings[filter.key];
  // Decided once, so the group never folds itself while being used.
  if (more === null) setMore(MORE.some(value));

  const row = (filter: Filter) => (
    <SwitchRow
      key={filter.key}
      id={filter.key}
      label={t(filter.label)}
      beta={filter.beta}
      hint={filter.hint && t(filter.hint)}
      count={counts?.[filter.key]}
      checked={value(filter)}
      onChange={(checked) => update({ [filter.key]: checked })}
    />
  );

  return (
    <div className={on ? 'app' : 'app paused'}>
      <header className="hero">
        <Brand>
          <a className="icon-button heart" href={SPONSOR_URL} target="_blank" rel="noreferrer" aria-label={t('supportProject')} title={t('supportProject')}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M10 16.5C5.5 13.5 2.75 10.8 2.75 7.75a3.6 3.6 0 0 1 7.25-1.4 3.6 3.6 0 0 1 7.25 1.4c0 3.05-2.75 5.75-7.25 8.75Z" />
            </svg>
          </a>
          <button ref={gear} type="button" className="icon-button" aria-label={t('settings')} title={t('settings')} onClick={() => setView('settings')}>
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M3 6h8m4 0h2M3 14h2m4 0h8" />
              <circle cx="13" cy="6" r="2" />
              <circle cx="7" cy="14" r="2" />
            </svg>
          </button>
        </Brand>
        <MasterSwitch on={on} stats={stats} ads={settings.removeSponsored} onChange={(cleanMode) => update({ cleanMode })} />
      </header>

      <main ref={fitScrollbar}>
        {rating.count !== null && <RatingCard count={rating.count} onAnswer={answerRating} />}

        {GROUPS.map((group) => (
          <section key={group.title} aria-labelledby={group.title}>
            <h2 id={group.title}>{t(group.title)}</h2>
            <div className="card">{group.filters.map(row)}</div>
          </section>
        ))}

        <section>
          <h2>
            <button type="button" className="more" aria-expanded={!!more} aria-controls="more-options" onClick={() => setMore(!more)}>
              {t('groupMore')}
              <svg viewBox="0 0 12 12" aria-hidden="true">
                <path d="M3 4.5l3 3 3-3" />
              </svg>
            </button>
          </h2>
          <div id="more-options" className="card" hidden={!more}>
            {MORE.map(row)}
          </div>
        </section>

        <MutedWords words={settings.mutedWords} count={counts?.mutedWord} onAdd={addWord} onRemove={removeWord} />

        <div className="card reveal">
          <SwitchRow
            id="reveal"
            label={t('reveal')}
            hint={t('revealHint')}
            checked={settings.revealHidden}
            onChange={(revealHidden) => update({ revealHidden })}
          />
        </div>

        <nav className="links">
          <a href={FRIENDS_URL} target="_blank" rel="noreferrer">
            {t('friendsFeed')}
          </a>
          <a href={REPORT_URL} target="_blank" rel="noreferrer">
            {t('reportAd')}
          </a>
        </nav>

        <Total count={stats?.allTime} since={stats?.since} />
      </main>

      {failed && (
        <p role="alert" className="toast">
          {t('saveFailed')}
        </p>
      )}
    </div>
  );
}
