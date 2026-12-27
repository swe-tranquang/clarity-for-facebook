import { t } from '../i18n';
import type { Stats } from '../useTabStats';

interface MasterSwitchProps {
  on: boolean;
  stats: Stats | null | undefined;
  ads: boolean;
  onChange: (on: boolean) => void;
}

const POSTS = [
  [3, 5, 2],
  [5, 2, 3],
  [2, 3, 5],
];
// [position along the lines, top, angle]; above 1 is the free end of the track
const SCRAPS = [
  [0.08, 18.5, -24],
  [0.25, 28.5, 38],
  [0.42, 18.5, 52],
  [0.58, 28.5, -12],
  [0.75, 18.5, 18],
  [0.92, 28.5, -44],
  [1.135, 17, 30],
  [1.186, 30, -36],
];

function Broom() {
  return (
    <svg className="broom" viewBox="-72.7 -75.5 124 124">
      <g transform="rotate(32 0 -24)">
        <path className="stick" d="M0-78V-20" />
        <path className="bristles" d="M-21-5H21Q24 14 31 31Q32 36 27 36H-27Q-32 36-31 31Q-24 14-21-5Z" />
        <path className="band" d="M-13-22H13Q18-22 19-16L21-4H-21L-19-16Q-18-22-13-22Z" />
        <path className="straws" d="M-10 13L-13 33M10 13L13 33" />
      </g>
    </svg>
  );
}

function Status({ on, stats, ads }: Omit<MasterSwitchProps, 'onChange'>) {
  if (!on) return <p className="status-text">{t('offStatus')}</p>;
  if (stats === undefined) return <p className="status-text" />;
  if (stats === null) {
    return (
      <p className="status-text">
        {t('notFacebook')}{' '}
        <a href="https://www.facebook.com/" target="_blank" rel="noreferrer">
          {t('openFacebook')}
        </a>
      </p>
    );
  }
  const unsupported = ads && stats.languageSupported === false;
  const count = stats.total > 0 && (
    <p className="status-count">
      <strong>{stats.total}</strong>
      <span>{t(stats.total === 1 ? 'hiddenOne' : 'hiddenOther')}</span>
    </p>
  );
  if (unsupported) {
    return (
      <div className="with-note">
        {count}
        <p className="status-text">{t('languageNote')}</p>
      </div>
    );
  }
  return count || <p className="status-text">{t('nothingYet')}</p>;
}

export function MasterSwitch({ on, stats, ads, onChange }: MasterSwitchProps) {
  return (
    <>
      <button
        type="button"
        role="switch"
        className="master"
        aria-checked={on}
        aria-label={t('masterLabel')}
        aria-describedby="status"
        onClick={() => onChange(!on)}
      >
        <span className="feed" aria-hidden="true">
          {POSTS.map((bars, row) => (
            <span key={row} className="line">
              {bars.map((share, index) => (
                <i key={index} style={{ flexGrow: share }} />
              ))}
            </span>
          ))}
          <span className="litter">
            {SCRAPS.map(([at, top, turn]) => (
              <i key={at} style={{ left: `calc(60px + (100% - 120px) * ${at})`, top, transform: `rotate(${turn}deg)` }} />
            ))}
          </span>
          <svg className="sparkle" viewBox="0 0 20 20">
            <path d="M10 0Q11.6 8.4 20 10Q11.6 11.6 10 20Q8.4 11.6 0 10Q8.4 8.4 10 0Z" />
          </svg>
        </span>
        <span className="knob" aria-hidden="true">
          <Broom />
        </span>
      </button>
      <div className="status">
        <div id="status" aria-live="polite">
          <Status on={on} stats={stats} ads={ads} />
        </div>
        <span className="state" aria-hidden="true">
          {t(on ? 'on' : 'off')}
        </span>
      </div>
    </>
  );
}
