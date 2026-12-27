import { useState, type FormEvent } from 'react';
import { t } from '../i18n';

interface MutedWordsProps {
  words: string[];
  count?: number;
  onAdd: (word: string) => void;
  onRemove: (word: string) => void;
}

export function MutedWords({ words, count, onAdd, onRemove }: MutedWordsProps) {
  const [draft, setDraft] = useState('');

  const add = (event: FormEvent) => {
    event.preventDefault();
    const word = draft.trim().replace(/\s+/g, ' ');
    if (!word) return;
    setDraft('');
    if (!words.some((w) => w.toLocaleLowerCase() === word.toLocaleLowerCase())) onAdd(word);
  };

  return (
    <section aria-labelledby="muted-title">
      <h2 id="muted-title">
        {t('mutedTitle')}
        {count ? <span className="count">{count}</span> : null}
      </h2>
      <div className="card muted">
        <form onSubmit={add}>
          <input
            type="text"
            value={draft}
            maxLength={80}
            placeholder={t('mutedPlaceholder')}
            aria-label={t('mutedPlaceholder')}
            aria-describedby="muted-hint"
            onInput={(e) => setDraft(e.currentTarget.value)}
          />
          <button type="submit" className="button" disabled={!draft.trim()}>
            {t('add')}
          </button>
        </form>
        <p id="muted-hint" className="hint">
          {t('mutedHint')}
        </p>
        {words.length > 0 && (
          <ul className="chips">
            {words.map((word) => (
              <li key={word}>
                <span dir="auto">{word}</span>
                <button type="button" aria-label={t('removeWord', word)} onClick={() => onRemove(word)}>
                  <svg viewBox="0 0 12 12" aria-hidden="true">
                    <path d="M3 3l6 6M9 3l-6 6" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
