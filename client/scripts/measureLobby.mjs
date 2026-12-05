// 로비 측정(2026-12-04 — 카드 흐름 + 설정창 하나). 화면 크기마다 실제로 눌러 들어가며 잰다.
//   ① 고른 카드의 크기가 그대로인가(kind의 카드 폭 = 창 옆에 선 카드 폭) — 세로 폰은 카드를 감춘다
//   ② 창이 화면 안에 있는가 · 문서가 넘치지 않는가 · 잠긴 상자에 잘려 닿을 수 없는 조작이 없는가
// 쓰는 법: 서버(8080)와 화면을 띄운 뒤  node scripts/measureLobby.mjs [http://localhost:3000]   · MOBILE_ONLY=1이면 폰만
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer-core');
const URL_ = process.argv[2] ?? 'http://localhost:3000';
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SIZES = [[1024, 600], [1024, 768], [1280, 720], [1280, 900], [1366, 768], [1600, 900], [1920, 1080], [844, 390], [667, 375], [390, 844]]
  .filter(([w, h]) => !process.env.MOBILE_ONLY || w < 1000 || h < 500);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new' });
let bad = 0;
for (const [W, H] of SIZES) {
  const mobile = W < 1000 || H < 500;
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: W, height: H, isMobile: mobile, hasTouch: mobile });
  await page.goto(`${URL_}/?opening=skip`);
  const open = scene => page.waitForSelector(`.title-menu[data-scene="${scene}"][data-phase="open"]`, { timeout: 60_000 });
  const click = sel => page.$eval(sel, e => e.click());
  const width = sel => page.$eval(sel, e => e.getBoundingClientRect().width).catch(() => 0);
  const report = async (label, cardBefore, cardSel) => {
    await sleep(500);
    const r = await page.evaluate(() => {
      const board = document.querySelector('.waiting-board, .lobby-form-board').getBoundingClientRect();
      // 닿을 수 없는 조작 — 스크롤되지 않는 상자(overflow hidden · clip)에 가운데가 잘려 있다
      const cut = [...document.querySelectorAll('.flow-window button, .flow-window input, .flow-window select')].filter(el => {
        const b = el.getBoundingClientRect();
        if (b.width === 0) return false;
        const x = b.left + b.width / 2, y = b.top + b.height / 2;
        for (let p = el.parentElement; p; p = p.parentElement) {
          const o = getComputedStyle(p).overflowY;
          const q = p.getBoundingClientRect();
          if ((o === 'auto' || o === 'scroll') && (y < q.top || y > q.bottom)) return false; // 넘기면 닿는다
          if ((o === 'hidden' || o === 'clip') && (x < q.left || x > q.right || y < q.top || y > q.bottom)) return true;
        }
        return x < 0 || x > innerWidth || y < 0 || y > innerHeight;
      }).map(e => (e.getAttribute('aria-label') ?? e.textContent).trim().slice(0, 12));
      return {
        board: [board.left, board.top, board.width, board.height].map(Math.round),
        out: board.left < -1 || board.top < -1 || board.right > innerWidth + 1 || board.bottom > innerHeight + 1,
        doc: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight,
        cut,
      };
    });
    const after = cardSel ? await width(cardSel) : 0;
    const shrunk = cardSel && after > 0 && Math.abs(after - cardBefore) > 1;
    const ng = r.out || r.doc || r.cut.length > 0 || shrunk || (cardSel && after === 0 && !(W < 768 && H > W));
    if (ng) bad++;
    console.log(`${ng ? 'NG' : 'ok'}  ${W}x${H}  ${label.padEnd(14)} 창 ${r.board.join(',')}  카드 ${cardBefore.toFixed(0)}→${after.toFixed(0)}${r.out ? '  창이 화면 밖' : ''}${r.doc ? '  문서 넘침' : ''}${r.cut.length ? '  닿을 수 없음: ' + r.cut.join(' · ') : ''}`);
  };
  for (const kind of ['normal', 'enhance']) {
    await open('kind');
    const before = await width(`.flow-group[data-group="kind"] .title-slot-${kind}`);
    await click(`.flow-group[data-group="kind"] .title-slot-${kind} button`);
    await open('chosen');
    await page.waitForSelector('.waiting-board', { timeout: 8000 });
    await report(kind, before, `.flow-strip .title-slot-${kind}`);
    await page.evaluate(() => [...document.querySelectorAll('.waiting-board button')].find(b => b.textContent.includes('펼치기'))?.click());
    await report(`${kind}+규칙`, before, `.flow-strip .title-slot-${kind}`);
    await page.evaluate(() => [...document.querySelectorAll('.mode-toggle-button')].find(b => b.textContent === '팀전')?.click());
    await report(`${kind}+팀전`, before, `.flow-strip .title-slot-${kind}`);
    if (kind === 'enhance') {
      // 팀 넷을 봇으로 채운다 — 가장 긴 팀 상자
      await page.evaluate(() => { for (let i = 0; i < 2; i++) [...document.querySelectorAll('.waiting-board button')].find(b => b.textContent.includes('팀 추가'))?.click(); });
      await sleep(300);
      await page.evaluate(() => document.querySelectorAll('.squad-box-foot button').forEach(b => b.textContent.includes('봇') && b.click()));
      await report('enhance+팀 넷', before, '.flow-strip .title-slot-enhance');
    }
    await click('.lobby-back');
  }
  await open('kind');
  const before = await width('.flow-group[data-group="kind"] .title-slot-join');
  await click('.flow-group[data-group="kind"] .title-slot-join button');
  await open('chosen');
  await report('join', before, '.flow-strip .title-slot-join');
  await ctx.close();
}
await browser.close();
console.log(bad ? `문제 ${bad}곳` : '모두 정상');
process.exit(bad ? 1 : 0);
