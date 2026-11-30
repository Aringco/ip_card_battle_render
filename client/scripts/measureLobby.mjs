// 로비 레이아웃 실측 도구 — 폼에 항목을 추가한 뒤 스크롤바가 생기지 않는지 확인한다.
//
// 폼(.stage-form)은 position:absolute라 스테이지 박스를 밀어낼 수 없다. 그래서 항목을
// 하나만 더해도 조용히 잘리거나 스크롤바가 생기는데, 눈으로는 잘 안 보인다.
// 이 스크립트가 실제 Chrome을 띄워 각 단계·뷰포트의 박스를 재고 스크린샷을 남긴다.
//
// 사용법:
//   1) 프로덕션 빌드를 띄운다  : npx next build && npx next start -p 3200
//   2) 다른 터미널에서 실행     : node scripts/measureLobby.mjs
//      (포트를 바꾸려면)        : LOBBY_URL=http://localhost:3000/ node scripts/measureLobby.mjs
//
// dev 서버로 재면 Turbopack이 낡은 CSS 청크를 내주는 경우가 있어 값이 코드와 안 맞을 수
// 있다. 값이 이상하면 .next를 지우고 프로덕션 빌드로 다시 잴 것.
//
// puppeteer-core가 없으면: npm i -D puppeteer-core

import fs from 'node:fs';
import path from 'node:path';

const URL_BASE = process.env.LOBBY_URL ?? 'http://localhost:3200/';
// ?opening=skip — 오프닝(덱 · 카드 세 장 메뉴, 2026-11-30)을 건너뛰고 첫 갈림길('kind')에서 시작한다
const CHROME = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = path.resolve('lobby-shots');
const SETTLE = 900; // 확장 300ms + 폼 페이드 200ms 가 끝나고도 남는 여유
const sleep = ms => new Promise(r => setTimeout(r, ms));

const VIEWPORTS = [
  { w: 1280, h: 900 },
  // 세로가 가장 빠듯한 노트북 해상도 — 폼 배율 상한이 여기서 먼저 걸린다.
  // 이 줄이 없어서 방 만들기 카드가 768 높이에서 넘치는 것을 오래 놓쳤다.
  { w: 1366, h: 768 },
  { w: 1920, h: 1080 },
  { w: 390, h: 844, mobile: true },
  // 가로 폰(2026-10-31 — MOBILE_RESPONSIVE_PROPOSAL.md L0). 이 크기가 없어서 팀전 방 만들기 폼이 가로 폰에서 팀 이름 · 규칙 버튼을
  // 잘라 먹는 것(B1)을 놓쳤다. 폰은 isMobile · hasTouch로 띄운다(방향 · 터치 조건의 CSS가 실제 폰처럼 걸린다).
  { w: 844, h: 390, mobile: true },
  { w: 667, h: 375, mobile: true },
];
// MOBILE_ONLY=1이면 폰 크기만 잰다(데스크톱이 그대로인지는 전체를 돌려 이전 출력과 비교한다)
if (process.env.MOBILE_ONLY) VIEWPORTS.splice(0, VIEWPORTS.length, ...VIEWPORTS.filter(v => v.mobile));

async function measure(page, label) {
  return page.evaluate(label => {
    const q = s => document.querySelector(s);
    const box = el => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    };
    let openForm = null;
    for (const sel of ['.stage-form-solo', '.stage-form-enhance', '.stage-form-create', '.stage-form-individual', '.stage-form-join']) {
      const el = q(sel);
      if (el && getComputedStyle(el).opacity === '1') openForm = el;
    }
    // 폼 카드는 흰 배경에서 나무 액자 백보드(.lobby-form-board)로 바뀌었다.
    // 예전 [class*="bg-white"] 선택자는 이제 아무것도 못 찾아 "카드" 칸이 늘 '-'로 나온다.
    const card = openForm?.querySelector('.lobby-form-board');
    const safe = box(q('.lobby-safe'));
    return {
      label,
      viewport: { w: innerWidth, h: innerHeight },
      safe,
      card: box(card),
      // 안전영역이 화면 밖으로 나갔는가 (좁은 화면에서 테이블 확대 시 발생했던 문제)
      offscreen: safe
        ? safe.x < -2 || safe.y < -2 || safe.x + safe.w > innerWidth + 2 || safe.y + safe.h > innerHeight + 2
        : false,
      formScroll: openForm
        ? { v: openForm.scrollHeight > openForm.clientHeight + 1, scrollH: openForm.scrollHeight, clientH: openForm.clientHeight }
        : null,
      // 카드 **안쪽**의 스크롤(.lobby-form-scroll). 위 formScroll(.stage-form)과 다른
      // 상자다 — 화면에 실제로 초록 막대가 그려지는 쪽은 대개 이쪽이고, 예전에는 재지
      // 않아 "문제 없음"이라고 말하면서 방 만들기·방 참가하기에 스크롤바가 떠 있었다.
      cardScroll: (() => {
        const sc = openForm?.querySelector('.lobby-form-scroll');
        if (!sc) return null;
        return { v: sc.scrollHeight > sc.clientHeight + 1, over: sc.scrollHeight - sc.clientHeight };
      })(),
      pageScroll: document.documentElement.scrollHeight > document.documentElement.clientHeight + 1,
      // 닿을 수 없는 조작 — 열린 폼 안의 입력칸 · 버튼이 **스크롤되지 않는** 조상(overflow hidden · clip)에 잘려 보이지 않는 개수(B1의 그물).
      // 스크롤되는 조상에 잘린 것은 내려서 닿을 수 있으니 세지 않는다.
      unreachable: (() => {
        if (!openForm) return 0;
        let n = 0;
        for (const el of openForm.querySelectorAll('input, button, select, textarea')) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          for (let a = el.parentElement; a && a !== openForm; a = a.parentElement) {
            const cs = getComputedStyle(a);
            // 가장 가까운 스크롤 상자 안에 있으면 내려서 닿는다 — 그 바깥의 잠긴 상자(2열 격자 등)는 따지지 않는다
            if (/(auto|scroll)/.test(cs.overflowY)) break;
            const clips = /(hidden|clip)/.test(cs.overflowY);
            if (!clips) continue;
            const ar = a.getBoundingClientRect();
            if (r.top >= ar.bottom - 2 || r.bottom > ar.bottom + 2 && r.top + r.height / 2 > ar.bottom) { n++; break; }
          }
        }
        return n;
      })(),
    };
  }, label);
}

/** 접힌 규칙 묶음의 머리 버튼을 누른다 — 제목 글자로 찾는다(개발자 대기실은 묶음이 셋이라 어느 것인지 고른다). */
async function openRules(page, formSel, heading = '게임 규칙') {
  for (const b of await page.$$(`${formSel} button`)) {
    const t = await page.evaluate(el => el.textContent, b);
    if (t && t.includes(heading)) { await b.click(); return; }
  }
}

/**
 * 두 팀 이름 칸에 같은 값을 넣어 충돌 경고를 띄운다 — 이 경고가 폼에서 가장 키가 큰
 * 상태를 만든다(방 만들기 + 규칙 펼침 + 경고 한 줄). 경고가 실제로 떴는지까지 확인하는
 * 이유는, 안 뜬 채로 재면 "문제 없음"으로 보이지만 아무것도 재지 못한 것이기 때문이다.
 */
async function makeTeamNamesClash(page) {
  const inputs = await page.$$('.stage-form-create input[type="text"]');
  // [0]=닉네임 [1]=우리 팀 이름 [2]=상대 팀 이름
  for (const idx of [1, 2]) {
    await inputs[idx].click({ clickCount: 3 });
    await inputs[idx].type('특허나라');
  }
  return page.evaluate(() =>
    [...document.querySelectorAll('.stage-form-create p')].some(p => p.textContent.includes('두 팀 이름이 같아요')));
}

/** 팀 이름 충돌을 푼다 — 상대 팀 칸만 비우면 된다. */
async function clearTeamNameClash(page) {
  const inputs = await page.$$('.stage-form-create input[type="text"]');
  await inputs[2].click({ clickCount: 3 });
  await inputs[2].press('Backspace');
}

/**
 * 자리를 관전석으로 바꿔 안내문을 띄운다. 관전석은 기본값이 아니라서 그냥 열어두면
 * 이 상태를 한 번도 재지 못한다.
 *
 * ⚠️ 충돌 경고와 관전자 안내는 **같은 한 줄(FormCard의 description)을 나눠 쓰고**,
 * 충돌 쪽이 우선한다(그쪽은 제출을 막는 오류다). 그래서 충돌을 켜둔 채 관전석을 고르면
 * 안내가 영영 뜨지 않는다 — 반드시 충돌을 먼저 풀고 부를 것.
 */
async function pickSpectatorSeat(page, formSel) {
  // ⚠️ 자리 선택은 2026-09-09부터 **그림 버튼**이라 textContent가 비어 있다.
  //    글씨가 그림 안에 있어서, 이름은 aria-label에만 실린다 — 둘 다 본다.
  for (const b of await page.$$(`${formSel} button`)) {
    const t = await page.evaluate(el => `${el.textContent} ${el.getAttribute('aria-label') || ''}`, b);
    if (t && t.includes('관전')) { await b.click(); break; }
  }
  return page.evaluate(sel =>
    [...document.querySelectorAll(`${sel} p`)].some(p => p.textContent.includes('관전자는 지켜보기만')),
    formSel);
}

const { default: puppeteer } = await import('puppeteer-core');
fs.mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new' });
const results = [];
const errors = [];

/** 로비 첫 갈림길 — 일반전 / 강화전 카드(2026-11-30 — 카드 흐름 TitleMenu. 고른 카드가 왼쪽으로 옮겨 가는 연출이 끝날 때까지 기다린다) */
async function pickKind(page, kind) {
  // 뒤로가기로 돌아온 직후에는 카드가 덱으로 들어갔다 다시 나오는 중이라 누름을 받지 않는다 — 다 펼쳐질 때까지 기다린다
  await page.waitForSelector('.title-menu[data-scene="kind"][data-phase="open"]', { timeout: 15000 });
  await page.click(`.flow-group[data-group="kind"] .title-slot-${kind === 'enhance' ? 'enhance' : 'normal'} .title-face-body`);
  await sleep(SETTLE + 1200);
}

for (const vp of VIEWPORTS) {
  const page = await browser.newPage();
  await page.setViewport({ width: vp.w, height: vp.h, isMobile: !!vp.mobile, hasTouch: !!vp.mobile, isLandscape: !!vp.mobile && vp.w > vp.h });
  page.on('pageerror', e => errors.push(`${vp.w}x${vp.h} PAGEERROR: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`${vp.w}x${vp.h} ${m.text()}`); });

  await page.goto(`${URL_BASE}?opening=skip`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.lobby-safe', { timeout: 60000 }); // LoadingScreen 통과 대기
  await sleep(1000);

  const tag = `${vp.w}x${vp.h}`;
  const shot = n => page.screenshot({ path: path.join(OUT, `${tag}-${n}.png`) });

  // 첫 갈림길(2026-11-11) — 일반전 / 강화전. 고른 쪽에 따라 혼자 놀기는 곧바로 그 폼이 열린다
  results.push(await measure(page, `kind@${tag}`));               await shot('0-kind');
  await pickKind(page, 'normal');
  results.push(await measure(page, `home@${tag}`));               await shot('1-home');
  await page.click('.stage-col-solo > .stage-panel'); await sleep(SETTLE);
  // ⚠️ **접힌 상태를 먼저 잰다.** 규칙을 펼친 뒤에만 재면 스크롤이 "정상"으로 넘어가
  // 접힌 화면의 스크롤바를 놓친다 — 실제로 그렇게 놓쳐, 방 만들기·방 참가하기가
  // 열리자마자 초록 막대가 떠 있는데도 "문제 없음"이 나왔다.
  results.push(await measure(page, `solo@${tag}`));               await shot('2a-solo');
  await openRules(page, '.stage-form-solo');          await sleep(500);
  results.push(await measure(page, `solo+rules@${tag}`));         await shot('2-solo-rules');
  // 강화 모드 — 닉네임 + 게임 규칙(팀 이름 칸 없음). 폼은 늘 마운트돼 있어 펼친 규칙이 남으므로 일반 모드 규칙을 먼저 접는다
  await openRules(page, '.stage-form-solo');          await sleep(400);
  await page.click('.lobby-back');                    await sleep(SETTLE);
  await page.click('.lobby-back');                    await sleep(SETTLE);
  await pickKind(page, 'enhance');
  results.push(await measure(page, `home-enhance@${tag}`));       await shot('1b-home-enhance');
  await page.click('.stage-col-solo > .stage-panel'); await sleep(SETTLE);
  results.push(await measure(page, `enhance@${tag}`));            await shot('2c-enhance');
  await openRules(page, '.stage-form-enhance');       await sleep(500);
  results.push(await measure(page, `enhance+rules@${tag}`));      await shot('2d-enhance-rules');
  await openRules(page, '.stage-form-enhance');       await sleep(400);
  await page.click('.lobby-back');                    await sleep(SETTLE);
  await page.click('.lobby-back');                    await sleep(SETTLE);
  await pickKind(page, 'normal');
  await page.click('.stage-panel-multi');             await sleep(SETTLE);
  results.push(await measure(page, `multi@${tag}`));              await shot('3-multi');
  await page.click('.stage-col-create > .stage-panel'); await sleep(SETTLE);
  results.push(await measure(page, `create-pick@${tag}`));        await shot('4a0-create-pick');
  await page.click('.stage-col-create-team > .stage-panel'); await sleep(SETTLE);
  results.push(await measure(page, `create@${tag}`));             await shot('4a-create');
  await openRules(page, '.stage-form-create');        await sleep(500);
  results.push(await measure(page, `create+rules@${tag}`));       await shot('4-create-rules');

  // 폼이 가장 높아지는 상태 — 위 create+rules에 팀 이름 충돌 경고 한 줄이 더 얹힌다
  const clashShown = await makeTeamNamesClash(page);  await sleep(400);
  const clash = await measure(page, `create+clash@${tag}`);
  clash.note = clashShown ? '' : '*** 경고 안 뜸';
  results.push(clash);                                            await shot('5-create-clash');

  // 관전석을 고른 상태 — 안내문이 설명 줄을 갈아끼우고, 팀 이름 라벨도 바뀐다.
  // 충돌을 먼저 풀어야 한다(둘이 같은 줄을 쓰고 충돌이 우선한다 — 위 주석 참고).
  await clearTeamNameClash(page);                     await sleep(300);
  const specShown = await pickSpectatorSeat(page, '.stage-form-create'); await sleep(400);
  const spec = await measure(page, `create+spectator@${tag}`);
  spec.note = specShown ? '' : '*** 관전자 안내 안 뜸';
  results.push(spec);                                             await shot('6-create-spectator');

  // 개인전을 고른 방 만들기 — 팀 이름 두 칸과 자리 선택이 사라진다. **접힌 상태를 먼저** 잰다
  // (접힌 폼은 스크롤이 잠겨 있어 넘치면 [게임 규칙] 버튼이 잘린다 — 위 주석 참고).
  await page.goto(`${URL_BASE}?opening=skip`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.lobby-safe', { timeout: 60000 });
  await sleep(1000);
  await pickKind(page, 'normal');
  await page.click('.stage-panel-multi');             await sleep(SETTLE);
  await page.click('.stage-col-create > .stage-panel'); await sleep(SETTLE);
  await page.click('.stage-col-create-individual > .stage-panel'); await sleep(SETTLE);
  const ind = await measure(page, `individual@${tag}`);
  results.push(ind);                                              await shot('6b-create-individual');
  // 강화전 — 다같이 놀기가 두 열(방 만들기 · 방 참가하기)이고, 방 만들기는 곧바로 강화 개인전 폼이다
  await page.goto(`${URL_BASE}?opening=skip`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.lobby-safe', { timeout: 60000 });
  await sleep(1000);
  await pickKind(page, 'enhance');
  await page.click('.stage-panel-multi');             await sleep(SETTLE);
  results.push(await measure(page, `multi-enhance@${tag}`));      await shot('6b1-multi-enhance');
  await page.click('.stage-col-create > .stage-panel'); await sleep(SETTLE);
  results.push(await measure(page, `individual-enhance@${tag}`)); await shot('6b2-create-individual-enhance');
  await openRules(page, '.stage-form-individual');    await sleep(500);
  results.push(await measure(page, `individual+rules@${tag}`));    await shot('6c-create-individual-rules');

  // 초대 링크 **없이** 연 참가 폼 — 평소에 보게 되는 화면이다
  await page.goto(`${URL_BASE}?opening=skip`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.lobby-safe', { timeout: 60000 });
  await sleep(1000);
  await pickKind(page, 'normal');
  await page.click('.stage-panel-multi');             await sleep(SETTLE);
  await page.click('.stage-col-join > .stage-panel'); await sleep(SETTLE);
  results.push(await measure(page, `join@${tag}`));               await shot('6a-join');

  // 초대 링크로 들어온 참가 폼 — 안내 배너가 한 덩어리 더 붙는다.
  // 새로 열어야 한다(page.tsx의 ?room= 처리는 마운트 직후 한 번뿐이다).
  await page.goto(`${URL_BASE}?room=ABCD`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.lobby-safe', { timeout: 60000 });
  await sleep(1000 + SETTLE);
  const invite = await measure(page, `join+invite@${tag}`);
  // ⚠️ 방 코드 칸은 **placeholder로 찾는다.** 예전에는 `input.font-mono`로 집었는데,
  //    2026-09-09에 글꼴을 한 벌로 합치며 그 클래스를 걷어내자 곧바로 3건이 거짓 경보로
  //    떴다. 겉모습을 나타내는 클래스는 언제든 사라진다 — 화면에 보이는 값으로 짚을 것.
  const inviteOk = await page.evaluate(() => {
    const banner = [...document.querySelectorAll('.stage-form-join p')]
      .some(p => p.textContent.includes('초대 링크로 들어왔어요'));
    const code = [...document.querySelectorAll('.stage-form-join input')]
      .find(i => (i.placeholder || '').includes('ABCD'));
    return banner && code?.value === 'ABCD';
  });
  invite.note = inviteOk ? '' : '*** 안내/코드 채움 실패';
  results.push(invite);                                           await shot('7-join-invite');

  await page.close();
}
await browser.close();

let bad = 0;
console.log('label                   안전영역     카드         폼스크롤  카드스크롤  페이지스크롤  화면밖   비고');
for (const r of results) {
  const b = o => (o ? `${o.w}x${o.h}` : '-');
  // 규칙을 **펼친** 상태의 폼 스크롤은 2026-09-08부터 의도된 동작이다 — 펼치면 카드
  // 크기를 그대로 두고 넘치는 만큼 스크롤한다(globals.css의 data-rules-open 절).
  // 예전처럼 이것을 문제로 세면 매번 12건이 떠서 진짜 문제를 덮는다.
  // 규칙을 **접은** 상태(join+invite 등)에서 스크롤이 생기면 그때가 진짜 문제다.
  const scrollExpected = /\+rules|\+clash|\+spectator/.test(r.label);
  const formScrollBad = !!r.formScroll?.v && !scrollExpected;
  const cardScrollBad = !!r.cardScroll?.v && !scrollExpected;
  if (formScrollBad || cardScrollBad || r.pageScroll || r.offscreen || r.note || r.unreachable) bad++;
  console.log(
    r.label.padEnd(23),
    b(r.safe).padEnd(12),
    b(r.card).padEnd(12),
    (r.formScroll ? (r.formScroll.v ? (scrollExpected ? 'yes(정상)' : '*** YES') : 'no') : '-').padEnd(9),
    (r.cardScroll ? (r.cardScroll.v ? (scrollExpected ? `yes(정상 +${r.cardScroll.over})` : `*** YES +${r.cardScroll.over}`) : 'no') : '-').padEnd(11),
    (r.pageScroll ? '*** YES' : 'no').padEnd(13),
    (r.offscreen ? '*** YES' : 'no').padEnd(8),
    [r.unreachable ? `*** 닿을 수 없는 조작 ${r.unreachable}개` : '', r.note ?? ''].filter(Boolean).join(' '),
  );
}
console.log(`\n문제: ${bad === 0 ? '없음' : bad + '건'}`);
console.log(`콘솔 에러: ${errors.length ? errors.join('\n  ') : '없음'}`);
console.log(`스크린샷: ${OUT}`);
process.exit(bad === 0 && errors.length === 0 ? 0 : 1);
