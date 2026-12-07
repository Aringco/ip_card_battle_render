// 게임 화면 측정의 공통 부품 — **로비를 거치지 않고** 판을 연다(2026-12-04).
//
// 예전 스크립트는 로비의 버튼을 눌러 들어갔는데, 로비가 바뀔 때마다 조용히 멈췄다. 지금은 ws로 방을 만들어 시작한 뒤
// 그 자리(roomId · playerId)를 페이지의 sessionStorage에 넣고 /room/<코드>를 연다 — 화면이 쓰는 재접속 길 그대로다.
//
// 환경변수: PLAY_URL(기본 http://localhost:3000) · WS_URL(기본 ws://localhost:8080 — 화면이 바라보는 서버와 같아야 한다) · CHROME
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer-core');
const WebSocket = require('ws');

export const PLAY_URL = (process.env.PLAY_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const WS_URL = process.env.WS_URL ?? 'ws://localhost:8080';
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

const NAMES = ['씩씩한 너구리', '느긋한 참새', '용감한 거북이', '재빠른 문어', '졸린 카멜레온', '수줍은 고래', '명랑한 두더지', '엉뚱한 펭귄'];

/** 판의 종류 — 개인전은 나머지가 봇, 팀전은 모두 사람(ws) */
export const KINDS = {
  'normal-2': { mode: 'individual', players: 2 },
  'normal-3': { mode: 'individual', players: 3 },
  'enhance-2': { mode: 'individual', players: 2, enhance: true },
  'enhance-3': { mode: 'individual', players: 3, enhance: true },
  'enhance-8': { mode: 'individual', players: 8, enhance: true },
  // 강화전 팀전 2:2 — 나 + 봇 셋
  'squad-4': { mode: 'individual', players: 4, enhance: true, squads: true },
  // 4:4 — 나 + 봇 일곱. 팀 안 순서가 4! × 4!가지라 "내가 먼저 · 우리 팀이 이어서"만 맞춘다(팀 안 순서는 판마다 다르다 — --diff로 견주기엔 맞지 않다)
  'squad-8': { mode: 'individual', players: 8, enhance: true, squads: true, anyOrder: true },
  'team-2': { mode: 'team', players: 2 },
  'team-8': { mode: 'team', players: 8 },
  demo: { mode: 'team', players: 1, demo: true },
};

/** 시연을 켜는 이름 짝 — 암호는 server/demo/trigger.ts 한 곳에만 둔다(여기 옮겨 적지 않는다) */
function demoNames() {
  const src = fs.readFileSync(new URL('../../../server/demo/trigger.ts', import.meta.url), 'utf8');
  const value = name => src.match(new RegExp(`const ${name} = '([^']+)'`))[1];
  return { nickname: value('DEMO_NICKNAME'), teamName: value('DEMO_TEAM_NAME') };
}

async function connect() {
  const ws = new WebSocket(WS_URL);
  const log = [];
  ws.on('message', d => log.push(JSON.parse(d)));
  await new Promise((ok, fail) => {
    ws.once('open', ok);
    ws.once('error', () => fail(new Error(`게임 서버에 연결할 수 없다: ${WS_URL}`)));
  });
  return {
    close: () => ws.close(),
    send: m => ws.send(JSON.stringify(m)),
    async wait(type, when = () => true) {
      for (let i = 0; i < 200; i++) {
        const error = log.find(m => m.type === 'error');
        if (error) throw new Error(`서버: ${error.message}`);
        const found = log.find(m => m.type === type && when(m));
        if (found) return found;
        await sleep(25);
      }
      throw new Error(`${type}를 받지 못했다`);
    },
  };
}

/** 판을 시작하고 첫 사람의 자리를 돌려준다. **차례가 언제나 앉은 순서**가 되도록 맞춘다(일반 개인전은 순서가 무작위라 다시 연다) */
async function startGame(kind) {
  const spec = KINDS[kind];
  for (let attempt = 0; attempt < 100; attempt++) {
    const host = await connect();
    const others = [];
    const team = spec.mode === 'team' ? 'A' : 'player';
    const demo = spec.demo ? demoNames() : null;
    host.send({
      type: 'createRoom', mode: spec.mode, enhance: !!spec.enhance, team,
      nickname: demo?.nickname ?? NAMES[0],
      ...(spec.mode === 'team' ? { teamName: demo?.teamName ?? '초록 다람쥐단', otherTeamName: '붉은 여우단', settings: { firstTeam: 'A' } } : { bot: true, settings: spec.settings }),
    });
    const room = await host.wait('roomCreated');
    if (spec.mode === 'individual') {
      if (spec.squads) host.send({ type: 'setRoomMode', mode: 'team' });
      for (let i = 2; i < spec.players; i++) host.send({ type: 'addBot' });
    } else {
      for (let i = 1; i < spec.players; i++) {
        const c = await connect();
        c.send({ type: 'joinRoom', roomId: room.roomId, nickname: NAMES[i], team: i % 2 ? 'B' : 'A' });
        await c.wait('roomJoined');
        c.send({ type: 'ready' });
        others.push(c);
      }
    }
    await host.wait('lobbyState', m => m.players.length === Math.max(spec.players, 1) && m.players.every(p => p.ready));
    host.send({ type: 'startGame' });
    const { state } = await host.wait('gameStart');
    // 팀전은 내가 먼저 · 우리 팀이 이어서 두는 순서
    const mine = Object.values(state.squads ?? {}).find(q => q.sides.includes('p1'))?.sides ?? [];
    const expected = [...state.turnOrder].sort((a, b) => Number(mine.includes(b)) - Number(mine.includes(a)) || a.localeCompare(b));
    const ordered = spec.anyOrder
      ? state.turnOrder[0] === 'p1' && state.turnOrder.slice(0, mine.length).every(s => mine.includes(s))
      : state.turnOrder.join() === expected.join();
    if (state.activeTeam === state.turnOrder[0] && ordered) {
      return { roomId: room.roomId, playerId: room.playerId, team, leave: () => host.close(), close: () => others.forEach(o => o.close()) };
    }
    host.send({ type: 'forfeit', leave: true });
    host.close();
    others.forEach(o => o.close());
  }
  throw new Error('첫 차례 순서를 맞추지 못했다');
}

export const launch = () => puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });

/**
 * 판을 열고 첫 차례의 장소 선택까지 기다린다.
 * @param view { w, h, dpr?, phone? }
 * @returns { page, errors, close }
 */
export async function openGame(browser, kind, view) {
  const seat = await startGame(kind);
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
  await page.setViewport({ width: view.w, height: view.h, deviceScaleFactor: view.dpr ?? 1, isMobile: !!view.phone, hasTouch: !!view.phone });
  await page.evaluateOnNewDocument((roomId, playerId, team) => {
    sessionStorage.setItem('cardBattle_roomId', roomId);
    sessionStorage.setItem('cardBattle_playerId', playerId);
    sessionStorage.setItem('cardBattle_team', team);
  }, seat.roomId, seat.playerId, seat.team);
  await page.goto(`${PLAY_URL}/room/${seat.roomId}`);
  seat.leave(); // 화면이 그 자리를 이어받았다
  // 방을 비우고 나온다 — 남겨 두면 봇들이 30분 동안 계속 두어 서버가 점점 느려진다
  const close = async () => {
    await ctx.close();
    const c = await connect();
    c.send({ type: 'reconnect', roomId: seat.roomId, playerId: seat.playerId });
    await c.wait('gameSnapshot').catch(() => {});
    c.send({ type: 'forfeit', leave: true });
    await sleep(50);
    c.close();
    seat.close();
  };
  try {
    await page.waitForSelector('[data-place-key]', { timeout: 60_000 });
    if (kind !== 'demo' && view.h < view.w) await page.waitForSelector('.play-timer-bar', { timeout: 20_000 });
    // 폰의 "장소 선택" 알림 — 떴다가 칩으로 앉는다. 끝난 뒤에 재야 늘 같은 화면이다
    if (await page.waitForSelector('.m-phase-hero', { timeout: view.phone ? 1500 : 1 }).catch(() => null)) {
      await page.waitForFunction(() => !document.querySelector('.m-phase-hero'), { timeout: 5000 });
    }
  } catch (e) {
    await close();
    throw e;
  }
  await sleep(400);
  return { page, errors, close };
}

/** 장소를 하나 눌러 기술을 고를 수 있을 때까지 간다(강화전만 — 일반전 첫 턴은 고를 기술이 없어 곧바로 넘어간다) */
/** @returns 네 기술이 모두 Lv.1인가 — 뽑은 카드로 레벨이 오르면 문구가 달라져 견줄 수 없다 */
export async function toChoice(page) {
  await page.evaluate(() => document.querySelector('[data-place-key]:not([disabled])').click());
  await page.waitForFunction(() => document.querySelector('.play-cards-grid button:not([disabled]), .m-cards button:not([disabled])'), { timeout: 40_000 });
  await sleep(1800); // 짝이 맞았으면 레벨업까지 · 폰의 "행동 선택" 알림(1.2초)까지
  return page.$$eval('.enh-title-lv', e => e.every(x => x.textContent.trim() === 'Lv.1'));
}

/** 움직임을 멈춘다 — 한 번짜리 연출은 끝으로, 되풀이는 처음으로(잴 때마다 같은 순간이 되게) */
export async function freeze(page) {
  const step = () => {
    for (const a of document.getAnimations()) {
      try {
        if (Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish();
        else { a.pause(); a.currentTime = 0; }
      } catch { /* 이미 걷힌 연출 */ }
    }
  };
  await page.evaluate(step);
  await sleep(250); // 끝난 연출을 화면이 걷을 시간
  await page.evaluate(step);
}

/** 일을 n개씩 나눠 한다. 오래 걸리는 일은 포기하고 넘어간다(하나가 멈춰 전체가 서지 않게) */
export async function pool(items, n, work, onTimeout, limitMs = 120_000) {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => {
    while (queue.length) {
      const item = queue.shift();
      let timer;
      const late = new Promise(r => { timer = setTimeout(() => r('late'), limitMs); });
      if ((await Promise.race([work(item), late])) === 'late') onTimeout(item);
      clearTimeout(timer);
    }
  }));
}
