// Usage: node store/images/render.mjs <built extension dir> <output dir>
// Store screenshots and promo tiles, drawn from the built popup and invented content.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { messages, root, serve, settings, stats, stub } from '../screenshots/lib.mjs';
import { copy } from './copy.mjs';

const [build, out] = process.argv.slice(2).map((p) => path.resolve(p));
if (!out) throw new Error('usage: render.mjs <built extension dir> <output dir>');
fs.mkdirSync(out, { recursive: true });
const server = await serve(build);
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });
const uri = (buffer, type = 'png') => `data:image/${type};base64,${buffer.toString('base64')}`;
// The product's own styles, so the notice in the image cannot drift from the real one.
const noticeStyle = fs.readFileSync(path.join(root, 'src/content/reels.ts'), 'utf8').match(/const STYLE = `([^`]*)`/)[1];

async function reelsNotice(t, lang) {
  const page = await browser.newPage({ viewport: { width: 347, height: 313 }, deviceScaleFactor: 3 });
  await page.setContent('<div></div>');
  await page.evaluate(
    ({ style, lang, text, watch, home }) => {
      document.documentElement.lang = lang;
      const shadow = document.querySelector('div').attachShadow({ mode: 'open' });
      shadow.innerHTML = `<style>${style} :host { inset: 0; } p { text-wrap: balance; word-break: auto-phrase; }</style><div><p></p><button></button><a href="#"></a></div>`;
      shadow.querySelector('p').textContent = text;
      shadow.querySelector('button').textContent = watch;
      shadow.querySelector('a').textContent = home;
    },
    { style: noticeStyle, lang, text: t('reelsBlocked'), watch: t('reelsWatchOne'), home: t('reelsGoHome') }
  );
  const image = uri(await page.screenshot());
  await page.close();
  return image;
}

async function masterSwitch(cleanMode) {
  const page = await browser.newPage({ viewport: { width: 360, height: 600 }, deviceScaleFactor: 4, reducedMotion: 'reduce' });
  await page.addInitScript(stub, { strings: messages('en'), settings: { ...settings, cleanMode }, stats, flags: {} });
  await page.goto(`http://127.0.0.1:${server.address().port}/popup.html`);
  await page.waitForSelector('.master');
  const image = uri(await page.locator('.master').screenshot());
  await page.close();
  return image;
}

async function popupParts(locale) {
  const page = await browser.newPage({ viewport: { width: 360, height: 600 }, deviceScaleFactor: 3, reducedMotion: 'reduce' });
  await page.addInitScript(stub, { strings: messages(locale), settings: { ...settings, blockReelsPage: true }, stats, flags: {} });
  await page.goto(`http://127.0.0.1:${server.address().port}/popup.html`);
  await page.waitForSelector('.status-count');
  const shot = async (selector) => uri(await page.locator(selector).screenshot());
  const parts = {
    popup: uri(await page.screenshot()),
    switch: await shot('.master'),
    groups: await shot('section[aria-labelledby="groupGroups"]'),
    reels: await shot('section[aria-labelledby="groupReels"]'),
    muted: await shot('section[aria-labelledby="muted-title"]'),
    reveal: await shot('.reveal'),
  };
  await page.click('.brand button.icon-button');
  await page.waitForSelector('.about');
  await page.locator('.bar .icon-button').evaluate((el) => el.blur());
  // CJK fallback fonts reflow the text shortly after it first appears.
  await page.waitForTimeout(400);
  const box = await page.locator('.about').boundingBox();
  parts.settings = uri(await page.screenshot({ clip: { x: 0, y: 46, width: 360, height: box.y + box.height - 36 } }));
  await page.close();
  return parts;
}

// Wide drawings, so that little is cropped whatever the card height.
const art = [
  '<circle cx="232" cy="26" r="14" fill="#ffc62b"/><path d="M66 80L120 32L168 80Z" fill="#5b8c7a"/><path d="M130 80L196 40L262 80Z" fill="#3f6e5f"/>',
  '<rect x="94" y="42" width="34" height="38" fill="#c9745a"/><rect x="138" y="20" width="40" height="60" fill="#5273b8"/><rect x="188" y="50" width="32" height="30" fill="#d9a441"/>',
  '<circle cx="140" cy="48" r="28" fill="#8b6fc0"/><circle cx="182" cy="54" r="20" fill="#5ba6ff"/><circle cx="212" cy="30" r="9" fill="#ffc62b"/>',
];

function post({ tag, picture = 0, gone, tall = 118 }) {
  return `<div class="post ${gone ? 'gone' : ''}">
    <div class="who"><i class="avatar a${picture}"></i><span><b style="width:${64 + picture * 12}px"></b><b class="thin" style="width:44px"></b></span>${tag ? `<em>${tag}</em>` : ''}</div>
    <svg viewBox="0 0 320 80" preserveAspectRatio="xMidYMid slice" style="height:${tall}px">${art[picture]}</svg>
  </div>`;
}

const css = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { width: 1280px; height: 800px; overflow: hidden; background: #e9eff9; color: #0d2147; font-family: system-ui, sans-serif; }
  body.ink { background: #0d2147; color: #fff; }
  h1 { font-size: 52px; line-height: 1.3; font-weight: 700; text-wrap: balance; }
  .top { position: absolute; top: 34px; left: 60px; right: 60px; text-align: center; }
  .abs { position: absolute; }
  .card { border-radius: 18px; box-shadow: 0 18px 50px rgb(9 26 62 / 0.18); display: block; }
  .post { background: #fff; border-radius: 16px; padding: 14px; box-shadow: 0 4px 16px rgb(9 26 62 / 0.1); }
  .post + .post { margin-top: 14px; }
  .post svg { display: block; width: 100%; border-radius: 10px; background: #dbe7f8; margin-top: 10px; }
  .who { display: flex; align-items: center; gap: 12px; }
  .who span { flex: 1; min-width: 70px; }
  .who b { display: block; height: 11px; border-radius: 6px; background: #9fb0cd; }
  .who b.thin { height: 8px; margin-top: 7px; background: #d3ddec; }
  .avatar { width: 38px; height: 38px; border-radius: 50%; }
  .a0 { background: #5b8c7a; } .a1 { background: #c9745a; } .a2 { background: #8b6fc0; }
  em { font-style: normal; font-weight: 700; font-size: 19px; line-height: 1.35; padding: 3px 12px; border-radius: 999px; background: #ffdf8a; color: #4a3200; max-width: 340px; text-align: center; }
  .stage { position: absolute; left: 0; right: 0; top: 140px; bottom: 30px; display: flex; justify-content: center; align-items: center; gap: 64px; }
  .panel { background: #f3f6fb; border-radius: 22px; padding: 22px 20px; box-shadow: 0 18px 50px rgb(9 26 62 / 0.18); display: flex; flex-direction: column; gap: 18px; }
  .panel img { display: block; width: 100%; }
  .gone { outline: 3px dashed #d79a14; outline-offset: -3px; }
  .gone svg, .gone .avatar, .gone b { opacity: 0.4; }
  .label { font-size: 26px; font-weight: 700; text-align: center; margin-bottom: 14px; color: #4a5b78; }
  .notice { display: block; border-radius: 22px; box-shadow: 0 18px 50px rgb(9 26 62 / 0.18); }
`;

async function compose(file, html, { locale = 'en', width = 1280, height = 800, ink = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(
    `<!doctype html><html lang="${locale.replace('_', '-')}"><style>${css} body{width:${width}px;height:${height}px}</style><body class="${ink ? 'ink' : ''}">${html}</body></html>`
  );
  await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
  // Report anything that spills out of the frame.
  const spill = await page.evaluate(() =>
    [...document.querySelectorAll('h1, img, .post, .panel, em')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5 || el.scrollWidth > el.clientWidth + 1;
      })
      .map((el) => el.tagName + '.' + el.className)
  );
  if (spill.length) console.log('SPILL', path.basename(file), spill.join(' '));
  await page.screenshot({ path: file });
  await page.close();
}

const only = process.env.LOCALES?.split(',');
for (const locale of fs.readdirSync(path.join(root, 'src/_locales')).filter((l) => !only || only.includes(l))) {
  const m = messages(locale);
  const t = (key) => m[key].message;
  const c = copy[locale];
  const p = await popupParts(locale);
  const save = (name, html, ink) => compose(path.join(out, `${locale}-${name}.png`), html, { locale, ink });

  await save(
    '1-before-after',
    `<div class="top"><h1>${c.feed}</h1></div>
    <div class="abs" style="left:110px;top:136px;width:490px"><div class="label">${c.before}</div>
      ${post({ tag: t('sponsored'), picture: 1, gone: true, tall: 100 })}${post({ picture: 0, tall: 100 })}${post({ tag: t('suggested'), picture: 2, gone: true, tall: 100 })}</div>
    <div class="abs" style="left:680px;top:136px;width:490px"><div class="label">${c.after}</div>
      ${post({ picture: 0, tall: 185 })}${post({ picture: 2, tall: 185 })}</div>`
  );

  await save(
    '2-popup',
    `<div class="abs" style="left:90px;top:0;width:620px;height:800px;display:flex;flex-direction:column;justify-content:center;gap:56px">
      <h1 style="font-size:60px">${c.popup}</h1><img src="${p.switch}" style="width:600px;display:block"></div>
    <img class="abs card" src="${p.popup}" style="right:100px;top:40px;width:432px">`,
    true
  );

  await save(
    '3-groups',
    `<div class="top"><h1>${c.groups}</h1></div>
    <div class="stage">
      <div style="width:520px">${post({ picture: 0, tall: 120 })}${post({ tag: t('unjoinedGroups'), picture: 1, gone: true, tall: 120 })}${post({ picture: 2, tall: 120 })}</div>
      <div class="panel" style="width:560px"><img src="${p.groups}"></div>
    </div>`
  );

  await save(
    '4-reels',
    `<div class="top"><h1>${c.reels}</h1></div>
    <div class="stage">
      <img class="notice" src="${await reelsNotice(t, locale.replace('_', '-'))}" style="width:520px">
      <div class="panel" style="width:560px"><img src="${p.reels}"></div>
    </div>`
  );

  await save(
    '5-privacy',
    `<div class="top"><h1>${c.privacy}</h1></div>
    <div class="stage">
      <div class="panel" style="width:570px"><img src="${p.muted}"><img src="${p.reveal}"></div>
      <div class="panel" style="width:520px;padding:12px"><img src="${p.settings}"></div>
    </div>`
  );
}

// Promo tiles carry no text: the same switch before and after sweeping.
const messy = await masterSwitch(false);
const clean = await masterSwitch(true);
const tile = (name, width, height, wide, gap) => {
  const tall = (wide * 52) / 332;
  const left = (width - wide) / 2;
  const top = (height - 2 * tall - gap) / 2;
  return compose(
    path.join(out, `${name}-${width}x${height}.png`),
    `<img src="${messy}" style="position:absolute;left:${left}px;top:${top}px;width:${wide}px">
     <img src="${clean}" style="position:absolute;left:${left}px;top:${top + tall + gap}px;width:${wide}px">`,
    { width, height, ink: true }
  );
};
await tile('promo', 440, 280, 404, 30);
await tile('marquee', 1400, 560, 1120, 64);

await browser.close();
server.close();
