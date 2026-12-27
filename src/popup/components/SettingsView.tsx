import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import browser from 'webextension-polyfill';
import { StorageService } from '@/utils/storage';
import { t } from '../i18n';
import { reviewUrl, SPONSOR_URL } from '../links';

const REPO = 'https://github.com/swe-tranquang/clarity-for-facebook';
// Firefox closes the popup when a file dialog opens, so importing happens in a tab there
const needsTab = () => navigator.userAgent.includes('Firefox') && !location.search.includes('settings');

interface SettingsViewProps {
  onReload: () => Promise<void>;
  onBack: () => void;
}

export function SettingsView({ onReload, onBack }: SettingsViewProps) {
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const reset = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  useEffect(() => back.current?.focus(), []);

  useEffect(() => {
    if (confirming) cancel.current?.focus();
    else if (wasConfirming.current) reset.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  const run = async (action: () => Promise<void>, done: string, failed: string) => {
    try {
      await action();
      setNotice({ text: t(done) });
    } catch {
      setNotice({ text: t(failed), error: true });
    }
  };

  const exportFile = () =>
    run(
      async () => {
        const data = await StorageService.exportSettings();
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        link.download = 'clarity-settings.json';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      },
      'exported',
      'exportFailed'
    );

  const importFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const picked = input.files?.[0];
    if (!picked) return;
    run(
      async () => {
        await StorageService.importSettings(JSON.parse(await picked.text()));
        await onReload();
      },
      'imported',
      'importFailed'
    );
    input.value = '';
  };

  const chooseFile = async () => {
    if (!needsTab()) return file.current?.click();
    await browser.tabs.create({ url: browser.runtime.getURL('popup.html?settings') });
    window.close();
  };

  const confirmReset = () => {
    setConfirming(false);
    run(
      async () => {
        await StorageService.resetSettings();
        await onReload();
      },
      'resetDone',
      'saveFailed'
    );
  };

  return (
    <>
      <header className="bar">
        <button ref={back} type="button" className="icon-button" aria-label={t('back')} onClick={onBack}>
          <svg viewBox="0 0 20 20" aria-hidden="true" className="flip">
            <path d="M12 4l-6 6 6 6" />
          </svg>
        </button>
        <h1>{t('settings')}</h1>
      </header>
      <main>
        <div className="card">
          <button type="button" className="row" onClick={exportFile}>
            {t('exportSettings')}
          </button>
          <button type="button" className="row" onClick={chooseFile}>
            {t('importSettings')}
          </button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={importFile} />
          {confirming ? (
            <div
              className="confirm"
              role="group"
              aria-labelledby="reset-question"
              onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), setConfirming(false))}
            >
              <p id="reset-question">{t('resetQuestion')}</p>
              <button type="button" className="button danger" onClick={confirmReset}>
                {t('reset')}
              </button>
              <button ref={cancel} type="button" className="button quiet" onClick={() => setConfirming(false)}>
                {t('cancel')}
              </button>
            </div>
          ) : (
            <button ref={reset} type="button" className="row" onClick={() => setConfirming(true)}>
              {t('resetSettings')}
            </button>
          )}
        </div>
        <p role="status" className={notice?.error ? 'notice error' : 'notice'}>
          {notice?.text}
        </p>
        <div className="about">
          <p>{t('syncNote')}</p>
          <p>{t('notAffiliated')}</p>
          <p>{t('version', browser.runtime.getManifest().version)}</p>
          <p className="about-links">
            <a href={REPO} target="_blank" rel="noreferrer">
              {t('sourceCode')}
            </a>
            <a href={SPONSOR_URL} target="_blank" rel="noreferrer">
              {t('supportProject')}
            </a>
            {reviewUrl() && (
              <a href={reviewUrl()} target="_blank" rel="noreferrer">
                {t('rateClarity')}
              </a>
            )}
          </p>
        </div>
      </main>
    </>
  );
}
