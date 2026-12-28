const WRAPPERS = new Set(['l.facebook.com', 'lm.facebook.com']);
const EVENTS = ['pointerdown', 'mousedown', 'mouseup', 'click', 'auxclick', 'contextmenu', 'dragstart', 'keydown'] as const;

const isFacebook = (host: string) => /(^|\.)(facebook\.com|fb\.com|fb\.watch|messenger\.com)$/.test(host);

function isTracking(part: string): boolean {
  try {
    return decodeURIComponent(part.split('=')[0]) === 'fbclid';
  } catch {
    return false;
  }
}

// Byte for byte apart from fbclid: signed addresses break when re-encoded.
function withoutTracking(address: string): string {
  const [, base, query, hash = ''] = /^([^?#]*)(?:\?([^#]*))?(#.*)?$/.exec(address)!;
  if (query === undefined) return address;
  const kept = query.split('&').filter((part) => !isTracking(part));
  return `${base}${kept.length ? `?${kept.join('&')}` : ''}${hash}`;
}

/** Where an outgoing link really goes, without Facebook's redirect and tracking; null to leave it alone. */
export function directUrl(href: string): string | null {
  try {
    let url = new URL(href);
    let address = href;
    const wrapped = WRAPPERS.has(url.hostname) && url.pathname === '/l.php';
    if (wrapped) {
      address = url.searchParams.get('u') ?? '';
      url = new URL(address);
    } else if (isFacebook(url.hostname) || !url.searchParams.has('fbclid')) return null;
    return url.protocol === 'http:' || url.protocol === 'https:' ? withoutTracking(address) : null;
  } catch {
    return null;
  }
}

interface Original {
  cleaned: string;
  href: string;
  rel: string | null;
}

/** Cleans a link as it is used, which covers clicks, new tabs and "copy link" without touching the feed. */
export class LinkCleaner {
  private enabled = false;
  // Weak, so that a post Facebook removes can be freed.
  private changed = new WeakMap<HTMLAnchorElement, Original>();

  constructor(private readonly doc: Document) {}

  // On the window in the capture phase, so it runs before Facebook's own handlers.
  listen(on: boolean): void {
    const view = this.doc.defaultView!;
    for (const type of EVENTS) {
      if (on) view.addEventListener(type, this.handle, true);
      else view.removeEventListener(type, this.handle, true);
    }
  }

  /** Switched off, every link goes back to how Facebook wrote it, warning page included. */
  use(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled) return;
    this.doc.querySelectorAll('a[href]').forEach((element) => {
      const link = element as HTMLAnchorElement;
      const original = this.changed.get(link);
      if (!original) return;
      this.changed.delete(link);
      if (link.getAttribute('href') !== original.cleaned) return;
      link.setAttribute('href', original.href);
      if (original.rel === null) link.removeAttribute('rel');
      else link.setAttribute('rel', original.rel);
    });
  }

  private handle = (event: Event) => {
    if (!this.enabled || (event.type === 'keydown' && (event as KeyboardEvent).key !== 'Enter')) return;
    const link = (event.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
    if (!link?.closest('[role="main"], [role="dialog"], [role="article"]')) return;
    // A link already cleaned keeps its first original.
    const url = this.changed.get(link)?.cleaned === link.getAttribute('href') ? null : directUrl(link.href);
    if (url) {
      this.changed.set(link, { cleaned: url, href: link.getAttribute('href')!, rel: link.getAttribute('rel') });
      link.setAttribute('href', url);
      link.rel = 'noopener noreferrer';
    }
    // Their handlers would swap the redirect back in or open it themselves.
    if (this.changed.get(link)?.cleaned === link.getAttribute('href')) event.stopImmediatePropagation();
  };
}
