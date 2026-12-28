import { findReels } from './detect';

// Which page does a container show? Answered by the container itself: it is labelled while on screen
// and keeps the label while hidden. The address bar is only evidence, as it can lead or lag the page.

// Addresses of things shown on top of a page. Search tabs such as /search/posts/ are pages of their own.
const OVERLAY = /^(?!\/search)(\/(photo|photo\.php|watch|reel|stories|permalink\.php|story\.php)(\/|$)|.*\/(posts|videos|photos|permalink)\/)/;
const ANCHOR = '[data-ad-rendering-role="profile_name"], h2, a[href] img';
// How long the address may trail the page it names. Nobody moves on from a page this fast.
const LAG_MS = 300;
// A page drawn while another was being hidden waits this long for its address.
const PENDING_MS = 1500;
const POLL_MS = 50;

interface Page {
  /** null until the address has caught up with a page drawn ahead of it. */
  path: string | null;
  /** The address when last looked at. */
  address: string;
  frame: number;
  anchors: [Element, string][];
  replaced: number;
  /** What it was called before it was renamed. */
  previous?: string;
  /** How many address changes had happened when it was last on screen. */
  moves: number;
}

// Facebook keeps earlier pages in the document, hidden from assistive technology. No layout is read:
// forcing it in the middle of a large update costs more than a frame.
export function isDisplayed(element: Element): boolean {
  const view = element.ownerDocument.defaultView!;
  if (!element.isConnected || element.closest('[aria-hidden="true"]')) return false;
  if (view.getComputedStyle(element).visibility === 'hidden') return false;
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (view.getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

const isAway = (element: Element) => element.closest('[aria-hidden="true"]') !== null;

const anchorsOf = (container: Element) =>
  Array.from(container.querySelectorAll(ANCHOR))
    .slice(0, 8)
    .map((node): [Element, string] => [node, node.textContent ?? '']);

export class Pages {
  private pages = new WeakMap<Element, Page>();
  // The container last seen on screen.
  private front: Element | null = null;
  private address = '';
  private moves = 0;
  // Containers first met out of sight: nothing announces their return.
  private unseen = new Set<Element>();
  /** Goes up when a label turns out to have been wrong. */
  corrections = 0;

  constructor(
    private readonly doc: Document,
    private readonly changed: () => void
  ) {}

  /** The label as it stands, without looking again. */
  known(container: Element): string {
    return this.pages.get(container)?.path ?? '';
  }

  /** The page in front, for work that has no container yet. */
  current(): string {
    const address = this.see();
    return OVERLAY.test(address) && this.front ? this.known(this.front) : address;
  }

  /** Whether a change to `target` brought one of the containers never labelled into view. */
  revealed(target: Element): boolean {
    let found = false;
    for (const container of this.unseen) {
      if (container.isConnected && !(target.contains(container) && isDisplayed(container))) continue;
      this.unseen.delete(container);
      found ||= container.isConnected;
    }
    return found;
  }

  /** The address whose rules apply to the container; '' when that cannot be told yet. */
  of(container: Element, frame: number): string {
    const address = this.see();
    const page = this.pages.get(container);
    if (page && page.frame === frame && page.address === address) return page.path ?? '';
    // Under a dialog or viewer nothing changes its label, and a new one cannot be named yet.
    const overlay = OVERLAY.test(address);
    if (overlay && page) return page.path ?? '';
    // A list drawn inside a page already labelled belongs to it.
    const outer = overlay && container.parentElement?.closest('[role="main"]');
    if (outer && this.known(outer)) return this.known(outer);

    if (!page) {
      // The Reels viewer needs no label, and must not count as a page left behind.
      if (!isDisplayed(container)) {
        this.unseen.add(container);
        return '';
      }
      if (container.matches('[role="main"]') && findReels(container)) return '';
      // Only a page drawn before any change of address can still be waiting for its own.
      const waiting = this.addressIsOld(address, container);
      let early = overlay;
      if (waiting && this.front!.isConnected && !isDisplayed(this.front!)) {
        const front = this.pages.get(this.front!)!;
        // Renamed to this address and then hidden: it was the page being left after all.
        if (front.previous !== undefined) this.correct(front, front.previous);
        else early = true;
      }
      const anchors = anchorsOf(container);
      const added = { path: early ? null : address, address, frame, anchors, replaced: 0, moves: this.moves };
      this.pages.set(container, added);
      if (early || waiting) this.watch(container, added, address, (early ? PENDING_MS : LAG_MS) / POLL_MS);
      if (!early) this.front = container;
      return added.path ?? '';
    }

    // Half must be left: one post surviving a reused list says nothing about the rest.
    const holds = () => {
      const left = page.anchors.filter(([node, text]) => container.contains(node) && node.textContent === text).length;
      return left > 0 && left * 2 >= page.anchors.length;
    };
    if (address !== page.path) {
      // Styles are read only here, where the answer can change: forcing them costs.
      if (!isDisplayed(container)) return page.path ?? '';
      if (page.path === null) {
        if (address !== page.address) this.correct(page, address);
      } else if (!holds() || address === page.previous || (address !== page.address && Date.now() - page.replaced < LAG_MS)) {
        this.relabel(container, page, address);
      }
    } else if (!isAway(container)) {
      if (page.anchors.length && !page.anchors.some(([node]) => container.contains(node))) page.replaced = Date.now();
    }
    if (page.path === address && !isAway(container) && (page.anchors.length < 8 || !holds())) {
      page.anchors = anchorsOf(container);
    }
    page.address = address;
    page.frame = frame;
    if (page.path === address) {
      page.moves = this.moves;
      this.front = container;
    }
    return page.path ?? '';
  }

  private see(): string {
    const address = this.doc.location.pathname;
    if (address !== this.address) {
      this.address = address;
      this.moves += 1;
    }
    return address;
  }

  // The page last confirmed under this address has been there since: nothing announced a new one.
  private addressIsOld(address: string, next: Element): boolean {
    const front = this.front && this.pages.get(this.front);
    // Containers of one page hold one another and say nothing about each other.
    if (!front || this.front!.contains(next) || next.contains(this.front!)) return false;
    return front.path === address && front.moves === this.moves;
  }

  // A change of address alone announces itself with no event, so it is watched for. Without one a
  // page held as unknown was drawn under the address it belongs to.
  private watch(container: Element, page: Page, drawn: string, tries: number): void {
    const view = this.doc.defaultView!;
    view.setTimeout(() => {
      const address = this.doc.location.pathname;
      if (address === drawn && tries > 1) return this.watch(container, page, drawn, tries - 1);
      if (OVERLAY.test(address) || !isDisplayed(container) || (page.path !== null && address === drawn)) return;
      if (page.path === null) this.correct(page, address);
      else this.relabel(container, page, address);
      this.front = container;
      this.changed();
    }, POLL_MS);
  }

  private correct(page: Page, address: string): void {
    page.path = address;
    this.corrections += 1;
  }

  // Taken back if the container leaves the screen at once: it was the old page after all.
  private relabel(container: Element, page: Page, address: string): void {
    const before = page.path!;
    page.previous = before;
    this.correct(page, address);
    this.doc.defaultView!.setTimeout(() => {
      if (page.path !== address || isDisplayed(container)) return;
      this.correct(page, before);
      this.changed();
    }, PENDING_MS);
  }
}
