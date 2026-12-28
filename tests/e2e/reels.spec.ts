import { expect, test, type Page } from '@playwright/test';
import { launch, type Harness } from './extension';

type Kind = 'reel' | 'ad';
interface Seen {
  /** Most of the screen any ad covered in a painted frame, and how many frames showed one at all. */
  worst: number;
  frames: number;
}

const body = `<style>
  body { margin: 0 }
  #scroller { height: 100vh; overflow-y: scroll; scroll-snap-type: y mandatory }
  .card { height: 100vh; scroll-snap-align: start; scroll-snap-stop: always; position: relative; background: #222 }
  video { position: absolute; width: 100%; height: 100% }
  .info { position: absolute; bottom: 20px; color: #fff }
  nav { position: fixed; right: 0; top: 40% }
</style>
<div role="main"><div id="scroller"></div>
  <nav><div role="button" aria-label="Previous Card">up</div><div role="button" aria-label="Next Card">down</div></nav>
</div>`;

// Behaves like the live viewer: a far card is a placeholder, a near one holds only a video, and the
// author, links and "Ad" are mounted as it starts to enter and unmounted once it has left.
function viewer(kinds: Kind[]) {
  const scroller = document.getElementById('scroller')!;
  const near = (card: Element) => (card.getBoundingClientRect().top - scroller.getBoundingClientRect().top) / scroller.clientHeight;
  const filler = (n: number) => Array.from({ length: n }, () => '<div></div>').join('');

  const video = (card: Element) => card.querySelector('video');
  const setStage = (card: HTMLElement, stage: number) => {
    if (stage === 0) card.querySelectorAll('video, .body').forEach((el) => el.remove());
    else if (!video(card)) card.insertAdjacentHTML('beforeend', `<video loop></video><div class="body">${filler(79)}</div>`);
  };
  // Mounted in the scroll event, so the label is there once the card's top is at 0.9 of the screen.
  const labels = () => {
    for (const card of Array.from(scroller.children) as HTMLElement[]) {
      if (!card.getClientRects().length) continue;
      const info = card.querySelector('.info');
      const entering = Math.abs(near(card)) <= 0.9;
      if (entering && !info) {
        card.insertAdjacentHTML(
          'beforeend',
          `<div class="info"><a href="/profile.php?id=${card.id}">Name</a><div><span>${card.dataset.kind === 'ad' ? 'Ad' : 'Follow'}</span></div><div dir="auto"><span>${'caption '.repeat(26)}</span></div></div>`
        );
      } else if (!entering) info?.remove();
    }
  };
  scroller.addEventListener('scroll', labels);
  const enter = new IntersectionObserver(
    (entries) => {
      for (const { target, intersectionRatio } of entries) {
        const card = target as HTMLElement;
        if (intersectionRatio >= 0.6) video(card)?.play().catch(() => undefined);
        else video(card)?.pause();
      }
    },
    { root: scroller, threshold: [0, 0.1, 0.6] }
  );
  const add = (kind: Kind) => {
    const card = document.createElement('div');
    card.className = 'card';
    card.id = `reel${scroller.children.length}`;
    card.dataset.kind = kind;
    card.innerHTML = `<img alt="">${filler(16)}`;
    scroller.append(card);
    enter.observe(card);
  };
  kinds.forEach(add);

  const stages = () => {
    for (const card of Array.from(scroller.children) as HTMLElement[]) {
      if (card.getClientRects().length) setStage(card, Math.abs(near(card)) <= 1.8 ? 1 : 0);
    }
    labels();
    requestAnimationFrame(stages);
  };
  requestAnimationFrame(stages);

  // Facebook's own handlers go by position in the list, hidden or not.
  let index = 0;
  const current = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.intersectionRatio > 0.5) index = Array.prototype.indexOf.call(scroller.children, entry.target);
      }
    },
    { root: scroller, threshold: 0.51 }
  );
  Array.from(scroller.children).forEach((card) => current.observe(card));
  const go = (step: number) => scroller.children[index + step]?.scrollIntoView({ behavior: 'smooth' });
  document.querySelector('[aria-label="Previous Card"]')!.addEventListener('click', () => go(-1));
  document.querySelector('[aria-label="Next Card"]')!.addEventListener('click', () => go(1));
  document.addEventListener('keydown', (event) => {
    if (!event.key.startsWith('Arrow')) return;
    event.preventDefault();
    go(event.key === 'ArrowUp' ? -1 : 1);
  });

  const seen = { worst: 0, frames: 0 };
  Object.assign(window, { seen, addReel: add });
  const probe = document.body.appendChild(document.createElement('i'));
  probe.style.cssText = 'position:fixed;bottom:0;height:1px;display:block';
  let width = 1;
  new ResizeObserver(() => {
    const view = scroller.getBoundingClientRect();
    let most = 0;
    for (const card of document.querySelectorAll('[data-kind="ad"]')) {
      if (getComputedStyle(card).visibility !== 'visible') continue;
      const { top, bottom } = card.getBoundingClientRect();
      most = Math.max(most, (Math.min(bottom, view.bottom) - Math.max(top, view.top)) / view.height);
    }
    if (most > 0.001) seen.frames += 1;
    seen.worst = Math.max(seen.worst, most);
  }).observe(probe);
  const tick = () => {
    probe.style.width = `${(width = 3 - width)}px`;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

let app: Harness;
test.afterEach(async () => {
  await app.close();
});

async function open(kinds: Kind[]): Promise<Page> {
  app = await launch(body, undefined, '/reel/1');
  await app.page.evaluate(viewer, kinds);
  await app.page.waitForTimeout(500);
  return app.page;
}

/** The snapped card, and whether its video plays. */
const settled = (page: Page) =>
  page.evaluate(() => {
    const scroller = document.getElementById('scroller')!;
    const top = scroller.getBoundingClientRect().top;
    const card = Array.from(scroller.children).find((c) => c.getClientRects().length && Math.abs(c.getBoundingClientRect().top - top) < 2);
    return card ? `${card.id} ${card.querySelector('video')?.paused === false ? 'playing' : 'paused'}` : 'between';
  });
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: Seen }).seen);

const inputs: Record<string, (page: Page, step: 1 | -1) => Promise<unknown>> = {
  // A trackpad gesture: many small deltas, unlike mouse.wheel's single jump.
  wheel: async (page, step) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.synthesizeScrollGesture', { x: 200, y: 200, yDistance: -step * 450, speed: 1200 });
    await cdp.detach();
  },
  keyboard: (page, step) => page.keyboard.press(step > 0 ? 'ArrowDown' : 'ArrowUp'),
  button: (page, step) => page.getByRole('button', { name: step > 0 ? 'Next Card' : 'Previous Card' }).click(),
};

// One ad, then two in a row.
const kinds: Kind[] = ['reel', 'reel', 'ad', 'reel', 'ad', 'ad', 'reel', 'reel', 'reel'];

for (const [name, press] of Object.entries(inputs)) {
  test(`passes ads by ${name}, forwards and back`, async () => {
    const page = await open(kinds);
    for (const [step, expected] of [[1, 'reel1'], [1, 'reel3'], [1, 'reel6'], [1, 'reel7'], [-1, 'reel6'], [-1, 'reel3'], [-1, 'reel1']] as const) {
      await press(page, step);
      await expect.poll(() => settled(page), { message: `towards ${expected}` }).toBe(`${expected} playing`);
      await page.waitForTimeout(150);
    }
    const result = await seen(page);
    process.stdout.write(`reels ${name.padEnd(8)} worst ad coverage ${result.worst.toFixed(3)}, frames with an ad ${result.frames}\n`);
    expect(result.worst).toBeLessThanOrEqual(0.15);
  });
}

test('leaves an ad that is opened directly, and keeps it out on the way back', async () => {
  const page = await open(['ad', 'reel', 'reel', 'reel']);
  await expect(page.locator('#reel0')).toBeVisible();
  await inputs.button(page, 1);
  await expect.poll(() => settled(page)).toBe('reel1 playing');
  await page.waitForTimeout(150);
  await inputs.button(page, -1);
  await expect(page.locator('#reel0')).toBeHidden();
  await expect.poll(() => settled(page)).toBe('reel1 playing');
  await page.waitForTimeout(300);
  expect(await settled(page)).toBe('reel1 playing');
});

test('blanks an ad with nothing after it, and removes it when the next reel arrives', async () => {
  const page = await open(['reel', 'ad']);
  await inputs.wheel(page, 1);
  await expect(page.locator('#reel1')).toHaveAttribute('data-clarity', 'blank');
  await page.waitForTimeout(800);
  const before = await settled(page);
  await page.evaluate(() => (window as unknown as { addReel(kind: string): void }).addReel('reel'));
  await expect(page.locator('#reel1')).toHaveAttribute('data-clarity', '');
  await expect.poll(() => settled(page)).toMatch(before.startsWith('reel1') ? /^reel2/ : /^reel0/);
  expect((await seen(page)).worst).toBeLessThanOrEqual(0.15);
});

test('keeps the Reels page\'s own "For you" link, and still clears the top bar', async () => {
  const link = (id: string) => `<a id="${id}" href="/reel/">Reels</a>`;
  const bars = `<div role="banner"><div role="navigation">${link('top')}</div></div><div role="navigation">${link('side')}</div>`;
  app = await launch(bars, undefined, '/reel/1');
  await expect(app.page.locator('#top')).toBeHidden();
  await expect(app.page.locator('#side')).toBeVisible();
  await app.page.evaluate(() => {
    history.pushState({}, '', '/');
    document.body.append(document.createElement('div'));
  });
  await expect(app.page.locator('#side')).toBeHidden();
});
