import { t } from '../i18n';

interface SwitchRowProps {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  beta?: boolean;
  count?: number;
  hint?: string;
}

export function SwitchRow({ id, label, checked, onChange, beta, count, hint }: SwitchRowProps) {
  const described = [hint && `${id}-hint`, count && `${id}-count`].filter(Boolean).join(' ');
  return (
    <button
      type="button"
      role="switch"
      className="row"
      aria-checked={checked}
      aria-labelledby={beta ? `${id}-label ${id}-beta` : `${id}-label`}
      aria-describedby={described || undefined}
      onClick={() => onChange(!checked)}
    >
      <span className="row-text">
        <span>
          <span id={`${id}-label`}>{label}</span>
          {beta && (
            <span id={`${id}-beta`} className="beta" title={t('betaHint')}>
              {t('beta')}
            </span>
          )}
        </span>
        {hint && (
          <span id={`${id}-hint`} className="hint">
            {hint}
          </span>
        )}
      </span>
      <span id={`${id}-count`} className="count slot">
        {count || null}
      </span>
      <span className="switch" aria-hidden="true" />
    </button>
  );
}
