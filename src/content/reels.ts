const STYLE = `
  :host { position: fixed; inset: 56px 0 0 0; z-index: 2147483647; display: flex; align-items: center; justify-content: center;
    background: #f3f6fb; color: #0d2147; font: 15px/1.4 system-ui, sans-serif; text-align: center; }
  p { margin: 0 24px 16px; }
  button, a { display: inline-block; margin: 4px; padding: 8px 16px; border: 0; border-radius: 6px; font: inherit;
    cursor: pointer; text-decoration: none; background: #dbe4f1; color: inherit; }
  a { background: #1160d6; color: #fff; }
  @media (prefers-color-scheme: dark) {
    :host { background: #0a1426; color: #e8effa; }
    button { background: #23375a; }
    a { background: #5ba6ff; color: #0a1426; }
  }
`;

import { findReels } from './detect';
import { isDisplayed } from './pages';

// The viewer's own list, or nothing: until it is drawn the page on screen is still the one being left.
const viewer = (doc: Document) =>
  Array.from(doc.querySelectorAll('[role="main"]')).filter(isDisplayed).map(findReels).find(Boolean) ?? null;

/** The video of the card snapped into view. */
function onScreen(list: Element): HTMLVideoElement | null {
  const view = list.getBoundingClientRect();
  const visible = (card: Element) => {
    const { top, bottom } = card.getBoundingClientRect();
    return Math.min(bottom, view.bottom) - Math.max(top, view.top);
  };
  const [card] = Array.from(list.children).sort((a, b) => visible(b) - visible(a));
  return card?.querySelector('video') ?? null;
}

/** Covers the Reels viewer when the user asked not to be shown it. */
export class ReelsPage {
  private enabled = false;
  private host: HTMLElement | null = null;
  private allowed = '';
  private muted = new Map<HTMLMediaElement, boolean>();

  constructor(
    private readonly doc: Document,
    private readonly message: (key: string) => string
  ) {}

  update(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.allowed = '';
    this.check();
  }

  /** Cheap enough to call on every change: single-page navigation has no event of its own. */
  check(): void {
    const path = this.doc.location.pathname;
    // "Watch this one" ends when that reel is left.
    if (path !== this.allowed) this.allowed = '';
    const block = this.enabled && path.startsWith('/reel/') && path !== this.allowed;
    if (block && !this.host) this.show();
    else if (!block && this.host) this.hide();
    // Videos can be added while covered.
    if (block) viewer(this.doc)?.querySelectorAll('video').forEach((video) => this.silence(video));
  }

  private onPlay = (event: Event) => {
    this.check();
    const media = event.target as HTMLMediaElement;
    if (this.host && viewer(this.doc)?.contains(media)) this.silence(media);
  };

  private silence(video: HTMLMediaElement): void {
    if (!this.muted.has(video)) this.muted.set(video, video.muted);
    video.muted = true;
    if (!video.paused) video.pause();
  }

  private show(): void {
    const host = this.doc.createElement('div');
    host.setAttribute('data-clarity-notice', '');
    const shadow = host.attachShadow({ mode: 'open' });
    const style = this.doc.createElement('style');
    style.textContent = STYLE;
    const box = this.doc.createElement('div');
    box.setAttribute('role', 'status');
    const text = this.doc.createElement('p');
    text.textContent = this.message('reelsBlocked') || 'Reels are blocked.';
    const watch = this.doc.createElement('button');
    watch.type = 'button';
    watch.textContent = this.message('reelsWatchOne') || 'Watch this one';
    watch.addEventListener('click', () => this.allow());
    const home = this.doc.createElement('a');
    home.href = '/';
    home.textContent = this.message('reelsGoHome') || 'Go to home';
    box.append(text, watch, home);
    shadow.append(style, box);
    this.host = host;
    this.doc.documentElement.append(host);
    this.doc.addEventListener('play', this.onPlay, true);
  }

  private hide(): void {
    this.doc.removeEventListener('play', this.onPlay, true);
    this.host?.remove();
    this.host = null;
    this.muted.forEach((muted, video) => (video.muted = muted));
    this.muted.clear();
  }

  private allow(): void {
    this.allowed = this.doc.location.pathname;
    const list = viewer(this.doc);
    const video = list && onScreen(list);
    this.hide();
    video?.play()?.catch(() => undefined);
  }
}
