import { createRoot } from 'react-dom/client';
import { Popup } from './components/Popup';
import { t } from './i18n';
import './styles.css';

document.documentElement.lang = t('langCode');
document.documentElement.dir = t('textDirection');
document.title = t('appName');

const root = document.getElementById('root');
if (root) createRoot(root).render(<Popup />);
