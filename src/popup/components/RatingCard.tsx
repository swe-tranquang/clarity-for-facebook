import { t } from '../i18n';

export function RatingCard({ count, onAnswer }: { count: number; onAnswer: (rate: boolean) => void }) {
  return (
    <div className="card rating" role="group" aria-labelledby="rating-text">
      <p id="rating-text">{t('ratePrompt', new Intl.NumberFormat(t('langCode')).format(count))}</p>
      <button type="button" className="button" onClick={() => onAnswer(true)}>
        {t('rateClarity')}
      </button>
      <button type="button" className="button quiet" onClick={() => onAnswer(false)}>
        {t('noThanks')}
      </button>
    </div>
  );
}
