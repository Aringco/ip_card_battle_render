// 게임 화면 측정 — 고치기 전과 후의 화면이 **정말 같은지**를 숫자로 확인한다(2026-12-04 다시 씀 — measureIndividual도 이것으로 합쳤다).
//
// 판의 종류(1:1 · 개인전 3 · 8명 · 팀전 · 시연, 일반전 · 강화전)와 화면 크기(PC 둘 · 가로 폰 둘)마다 판을 열어
// **화면의 모든 요소**의 자리 · 크기 · 글자색 · 바탕색 · 글씨 크기 · 층 · 글을 적는다. 눈으로는 3px 밀린 것을 알 수 없다.
//
//   cd client
//   node scripts/measurePlay.mjs                        넘침 · 콘솔 오류만 확인
//   node scripts/measurePlay.mjs --save before          지금 화면을 기준값으로(play-baselines/before.json — 커밋하지 않는다)
//   node scripts/measurePlay.mjs --diff before          기준값과 달라진 것
//   ONLY=enhance-3 node scripts/measurePlay.mjs …       이름에 그 글자가 든 화면만
//
// 게임 서버와 화면이 떠 있어야 한다 — PLAY_URL · WS_URL은 scripts/lib/playHarness.mjs 참고.
// 스크린샷은 play-shots/에 남는다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KINDS, freeze, launch, openGame, pool, sleep, toChoice } from './lib/playHarness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = path.join(here, '..', 'play-shots');
const BASES = path.join(here, '..', 'play-baselines');
const arg = name => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };

const VIEWS = [
  { w: 1920, h: 1080 },
  { w: 1366, h: 768 },
  { w: 844, h: 390, phone: true },
  { w: 667, h: 375, phone: true },
];

/** 판마다 · 잴 때마다 달라지는 것 — 안쪽은 재지 않는다(상자 자신은 잰다). 카드 필드의 카드 · 흐르는 시간 · 날리는 잎 */
const RANDOM_INSIDE = '.stack-area, .play-timer-bar, .m-emotes';
/** 잠깐 떴다 사라지는 알림 — 재는 순간에 따라 있거나 없다 */
const PASSING = '.turn-announce-banner';
/** 행동 선택 — 뽑은 카드에 따라 경험치 숫자 · 막대가 다르다 */
const RANDOM_AFTER_DRAW = `${RANDOM_INSIDE}, .exp-row, .m-rail, .m-sheets`;

/** 화면의 모든 요소를 한 줄씩 — 이름(태그.클래스#번호) → 자리 · 모양 · 글 */
function snapshot(skip, passing) {
  const out = {};
  const seen = {};
  for (const el of document.body.querySelectorAll('*')) {
    if (['SCRIPT', 'STYLE', 'NEXT-ROUTE-ANNOUNCER'].includes(el.tagName) || el.parentElement.closest(skip) || el.closest(`defs, ${passing}`)) continue;
    const b = el.getBoundingClientRect();
    if (b.width < 1 || b.height < 1) continue;
    const base = `${el.tagName.toLowerCase()}${el.classList[0] ? `.${el.classList[0]}` : ''}`;
    const key = `${base}#${(seen[base] = (seen[base] ?? -1) + 1)}`;
    const c = getComputedStyle(el);
    const text = el.matches('.play-timer-sec') ? '' : [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').trim();
    out[key] = [
      [b.left, b.top, b.width, b.height].map(Math.round).join(','),
      [c.color, c.backgroundColor, c.fontSize, c.fontWeight, c.zIndex, c.opacity, c.visibility, c.backgroundImage.length].join(' '),
      text,
    ];
  }
  const d = document.documentElement;
  return { items: out, overflow: [d.scrollWidth - d.clientWidth, d.scrollHeight - d.clientHeight] };
}

const jobs = Object.keys(KINDS)
  .flatMap(kind => VIEWS.map(view => ({ kind, view, name: `${kind}@${view.w}x${view.h}` })))
  .filter(j => !(j.kind === 'demo' && j.view.phone)) // 시연은 PC 화면뿐이다
  .filter(j => !process.env.ONLY || j.name.includes(process.env.ONLY));

const results = {};
const problems = [];
fs.mkdirSync(SHOTS, { recursive: true });
const browser = await launch();
await pool(jobs, 3, async ({ kind, view, name }) => {
  const from = Date.now();
  let tries = 0;
  let game;
  try {
    game = await openGame(browser, kind, view);
    const take = async (label, skip) => {
      await freeze(game.page);
      const shot = await game.page.evaluate(snapshot, skip, PASSING);
      results[label] = shot.items;
      if (shot.overflow.some(v => v > 0)) problems.push(`${label}: 페이지가 넘친다 ${shot.overflow}`);
      await game.page.screenshot({ path: path.join(SHOTS, `${label}.png`) });
    };
    await take(name, RANDOM_INSIDE);
    if (view.w !== 1366 && ['enhance-3', 'enhance-8', 'squad-4', 'squad-8'].includes(kind)) {
      // 상대 정보 카드 펼치기 → 한 사람 자세히 → (PC) 내 카드 펼치기
      const press = async (sel, times = 1) => {
        for (let i = 0; i < times; i++) { await game.page.$eval(sel, e => e.click()); await sleep(150); }
      };
      await press(view.phone ? '.m-name-btn' : '.play-cell-exp-b');
      await take(`${name}+펼침`, RANDOM_INSIDE);
      await press('.ofan[data-open] .ofan-cell', view.phone ? 2 : 1);
      await take(`${name}+자세히`, RANDOM_INSIDE);
      await press('.ofan-scrim');
      if (!view.phone) {
        await press('.play-cell-exp-a');
        await take(`${name}+${KINDS[kind].squads ? '우리 팀' : '내 카드'}`, RANDOM_INSIDE);
        await press('.ofan-scrim');
      }
    }
    if (KINDS[kind].enhance && (KINDS[kind].players <= 3 || KINDS[kind].squads)) {
      for (let i = 0; !(await toChoice(game.page)) && i < 12; i++) {
        tries++;
        await game.close();
        game = await openGame(browser, kind, view);
      }
      await take(`${name}+행동`, RANDOM_AFTER_DRAW);
      if (['enhance-3', 'squad-4', 'squad-8'].includes(kind) && view.w !== 1366) {
        // 특허랑이 → 대상 고르기(폰은 한 번 눌러 고르고 한 번 더)
        for (let i = 0; i < (view.phone ? 2 : 1); i++) {
          await game.page.evaluate(() => [...document.querySelectorAll('.play-cards-grid button, .m-cards button')].find(b => b.textContent.includes('특허랑이')).click());
          await sleep(150);
        }
        await sleep(600);
        if (!(await game.page.$('.tpick-slot'))) throw new Error('대상 고르기가 열리지 않았다');
        await take(`${name}+대상`, RANDOM_AFTER_DRAW);
      }
    }
  } catch (e) {
    problems.push(`${name}: ${e.message}`);
  }
  for (const e of new Set(game?.errors)) problems.push(`${name} 콘솔: ${e}`);
  await game?.close();
  if (process.env.TIMES) console.log(`${name} ${Math.round((Date.now() - from) / 100) / 10}초${tries ? ` · 다시 ${tries}번` : ''}`);
}, ({ name }) => problems.push(`${name}: 2분 안에 끝나지 않았다`));
browser.process()?.kill();
console.log(`화면 ${Object.keys(results).length}개를 쟀다`);

if (arg('--save')) {
  fs.mkdirSync(BASES, { recursive: true });
  fs.writeFileSync(path.join(BASES, `${arg('--save')}.json`), JSON.stringify(results));
  console.log(`기준값 저장: play-baselines/${arg('--save')}.json`);
}

let changed = 0;
if (arg('--diff')) {
  const base = JSON.parse(fs.readFileSync(path.join(BASES, `${arg('--diff')}.json`), 'utf8'));
  for (const label of Object.keys(results).sort()) {
    const [a, b] = [base[label], results[label]];
    if (!a) { problems.push(`${label}: 기준값에 없는 화면`); continue; }
    const lines = [];
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!a[key] || !b[key]) { lines.push(`${key} ${a[key] ? '사라짐' : '생김'}`); continue; }
      const d = ['자리', '모양', '글'].flatMap((what, i) => (a[key][i] === b[key][i] ? [] : [`${what} ${a[key][i]} → ${b[key][i]}`]));
      if (d.length) lines.push(`${key} ${d.join(' · ')}`);
    }
    changed += lines.length;
    if (lines.length) console.log(`\n${label} — ${lines.length}곳\n  ${lines.slice(0, 8).join('\n  ')}${lines.length > 8 ? `\n  … ${lines.length - 8}곳 더` : ''}`);
  }
  console.log(changed ? `\n달라진 곳 ${changed}곳` : '달라진 곳 없음');
}
console.log(problems.length ? `\n문제 ${problems.length}건\n  ${problems.join('\n  ')}` : '문제 없음');
process.exit(changed || problems.length ? 1 : 0);
