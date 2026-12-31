import type { Animal, ClientGameState, GameSettings, GameState, ServerMessage, TreeCard } from 'shared';
import { ANIMALS, ENHANCE_SETTINGS, SPECTATOR } from 'shared';
import { Room } from '../room';
import { syncGrowth } from '../engine/growth';
import { turnTimeMs } from '../room/turnTimer';

/**
 * 스킬 트리의 고르기 — 방(SKILL_TREE_CONCEPT.md §6, P2). 고르기는 남의 차례 · 연출 도중에도 오므로 시계 · 봇 · 연출 번호를
 * 건드리지 않아야 하고, 두 번 눌러도 하나만 들어야 한다.
 */

interface FakeSocket { readyState: number; sent: ServerMessage[]; send(data: string): void }
function fakeSocket(): FakeSocket {
  const sent: ServerMessage[] = [];
  return { readyState: 1, sent, send(data: string) { sent.push(JSON.parse(data) as ServerMessage); } };
}
const withState = (m: ServerMessage): m is Extract<ServerMessage, { state: ClientGameState }> => 'state' in m;
const last = (ws: FakeSocket) => [...ws.sent].reverse().find(withState)!.state;
const count = (ws: FakeSocket, type: ServerMessage['type']) => ws.sent.filter(m => m.type === type).length;
const stateOf = (room: Room) => (room as unknown as { state: GameState }).state;

/** 나(p1) + 봇(p2), 룰렛 없이 내가 먼저. exp만큼 내 네 카드를 채워 고를 것을 만든다 */
function game(exp = 0, settings: Partial<GameSettings> = {}) {
  const ws = fakeSocket();
  const room = new Room('ROOM', () => {});
  room.addPlayer(ws as never, 'me', '나', 'player', undefined, { ...ENHANCE_SETTINGS, festivalTurn: 999, secondComp: 'off', ...settings }, undefined, 'individual', true);
  room.addBot('me');
  room.startGame('me');
  const s = stateOf(room);
  if (exp > 0) {
    for (const a of ANIMALS) s.teams.p1.exp[a] = exp;
    syncGrowth(s, Math.random);
  }
  return { ws, room, s };
}
const mine = (s: GameState, a: Animal): TreeCard => s.enhance!.tree.p1.cards[a];
const pick = (room: Room, s: GameState, a: Animal, id = mine(s, a).offer!.options[0], who = 'me') =>
  room.handlePickGrowth(who, a, id, mine(s, a).queue[0].level, mine(s, a).offer!.left);

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

describe('고르기', () => {
  it('고르면 growthUpdate로만 알린다 — 연출 번호 · 제한시간은 그대로다', () => {
    const { ws, room, s } = game(20);
    const seq = last(ws).settleSeq;
    const results = count(ws, 'actionResult');
    jest.advanceTimersByTime(4000);
    const deadline = () => (room as unknown as { turnTimer: { deadline: number } }).turnTimer.deadline;
    const before = deadline();
    const id = mine(s, 'tiger').offer!.options[1];
    pick(room, s, 'tiger', id);
    expect(mine(s, 'tiger').picks[id]).toBe(1);
    expect(count(ws, 'actionResult')).toBe(results);
    const m = ws.sent.at(-1)!;
    expect(m.type).toBe('growthUpdate');
    expect(last(ws).settleSeq).toBe(seq);
    expect(last(ws).enhance!.tree.p1.cards.tiger.picks[id]).toBe(1);
    expect(deadline()).toBe(before);
  });

  it('봇의 차례에 골라도 봇의 수가 밀리거나 두 번 두지 않는다', () => {
    const { ws, room, s } = game(60);
    room.handleDrawCard('me', 'house');
    // 내 차례를 끝내고 봇의 차례로

    if (s.pendingChoice === null) room.handleTimeout();
    if (s.pendingChoice === 'p1') room.handlePassSkill('me');
    expect(stateOf(room).activeTeam).toBe('p2');
    const results = count(ws, 'actionResult');
    const timer = () => (room as unknown as { computer: { deadline: number } }).computer.deadline;
    const due = timer();
    const card = ANIMALS.find(a => mine(stateOf(room), a).offer)!;
    pick(room, stateOf(room), card);
    expect(count(ws, 'growthUpdate')).toBe(1);
    expect(timer()).toBe(due);
    jest.advanceTimersByTime(60_000);
    expect(count(ws, 'actionResult')).toBeGreaterThan(results);
  });

  it('같은 것을 두 번 보내면 하나만 든다 — 다음 후보에 같은 카드가 있어도', () => {
    const { ws, room, s } = game(40); // 양 · 토끼는 줄이 여럿이다
    const c = mine(s, 'sheep');
    expect(c.queue.length).toBeGreaterThan(1);
    const [level, left, id] = [c.queue[0].level, c.offer!.left, c.offer!.options[0]];
    const waiting = c.queue.length;
    room.handlePickGrowth('me', 'sheep', id, level, left);
    c.offer!.options[0] = id;
    room.handlePickGrowth('me', 'sheep', id, level, left);
    expect(c.queue.length).toBe(waiting - 1);
    expect(count(ws, 'growthUpdate')).toBe(1);
  });

  it('후보에 없는 카드 · 이상한 동물 이름 · 봇의 카드는 아무 일도 없다', () => {
    const { ws, room, s } = game(20);
    room.handlePickGrowth('me', 'tiger', 'TL1', mine(s, 'tiger').queue[0].level, 1);
    room.handlePickGrowth('me', 'constructor' as never, 'T0', 2, 1);
    room.handlePickGrowth('없는 사람', 'tiger', mine(s, 'tiger').offer!.options[0], 2, 1);
    expect(count(ws, 'growthUpdate')).toBe(0);
  });

  it('관전자와 멈춘 판에서는 고를 수 없다', () => {
    const { ws, room, s } = game(20);
    const watcher = fakeSocket();
    (room as unknown as { players: Map<string, unknown> }).players.set('w', { ws: watcher, playerId: 'w', memberId: 'm9', nickname: '관전', team: SPECTATOR, connected: true, ready: true });
    pick(room, s, 'tiger', undefined, 'w');
    room.handlePauseRequest('me');
    expect(last(ws).paused).toBe(true);
    pick(room, s, 'tiger');
    expect(count(ws, 'growthUpdate')).toBe(0);
    room.handleResume('me');
    pick(room, s, 'tiger');
    expect(count(ws, 'growthUpdate')).toBe(1);
  });
});

describe('토큰', () => {
  it('다시 뽑기 · 작은 강화 — 두 번 눌러도 토큰은 하나만 든다', () => {
    const { room, s } = game(40);
    const c = mine(s, 'rabbit');
    const [had, before] = [c.tokens, [...c.offer!.options]];
    room.handleSpendToken('me', 'rabbit', 'reroll', had);
    room.handleSpendToken('me', 'rabbit', 'reroll', had);
    expect(c.tokens).toBe(had - 1);
    expect(c.offer!.options).not.toEqual(before);
    room.handleSpendToken('me', 'rabbit', 'boost', c.tokens);
    expect(c.tokens).toBe(had - 2);
    expect(c.base).toBeGreaterThan(0);
  });
});

describe('재접속 · 봇 · 시간 · 설정', () => {
  it('재접속해도 같은 후보다', () => {
    const { ws, room, s } = game(20);
    const ws2 = fakeSocket();
    const options = ANIMALS.map(a => mine(s, a).offer!.options);
    room.handleDisconnect('me', ws as never);
    room.handleReconnect(ws2 as never, 'me');
    expect(ANIMALS.map(a => last(ws2).enhance!.tree.p1.cards[a].offer!.options)).toEqual(options);
  });

  it('봇은 두기 전에 쌓인 것을 모두 고르고, 그 이벤트가 화면에 간다', () => {
    const { ws, room } = game();
    const s = stateOf(room);
    for (const a of ANIMALS) s.teams.p2.exp[a] = 60;
    syncGrowth(s, Math.random);
    room.handleTimeout(); // 내 장소
    if (stateOf(room).pendingChoice === 'p1') room.handlePassSkill('me');
    expect(stateOf(room).activeTeam).toBe('p2');
    ws.sent.length = 0;
    for (let i = 0; i < 60 && !ws.sent.some(m => m.type === 'actionResult'); i++) jest.advanceTimersByTime(1000);
    const first = ws.sent.find(m => m.type === 'actionResult')!;
    if (first.type !== 'actionResult') throw new Error();
    expect(first.events.filter(e => e.type === 'growthPicked' && e.team === 'p2').length).toBeGreaterThanOrEqual(4);
  });

  it('행동을 고를 때 고를 것 하나에 5초, 최대 15초를 더 준다 — 장소를 고를 때는 아니다', () => {
    const { s } = game(0, { cardUnlock: 'start' });
    expect(turnTimeMs(s)).toBe(s.settings.drawTimeSec * 1000);
    s.pendingChoice = 'p1';
    const base = s.settings.actionTimeSec * 1000;
    expect(turnTimeMs(s)).toBe(base);
    s.teams.p1.exp.sheep = 10;
    syncGrowth(s, Math.random);
    expect(turnTimeMs(s)).toBe(base + 5000);
    s.teams.p1.exp.sheep = 200;
    syncGrowth(s, Math.random);
    expect(turnTimeMs(s)).toBe(base + 15_000);
    s.pendingChoice = null;
    expect(turnTimeMs(s)).toBe(s.settings.drawTimeSec * 1000);
  });

  it.each(['exp', 'start'] as const)('「기술 카드 열기」 %s가 판까지 간다', cardUnlock => {
    const { ws } = game(0, { cardUnlock });
    expect(ANIMALS.every(a => last(ws).enhance!.tree.p1.cards[a].opened)).toBe(cardUnlock === 'start');
  });

  it('체력은 보낸 값과 상관없이 정해진 값이다', () => {
    const { ws } = game(0, { targetScore: 50 });
    expect(last(ws).settings.targetScore).toBe(900);
  });
});

describe('봉인할 카드', () => {
  /** 디자인어에 봉인을 달고 내 행동 선택까지 — 상대의 네 카드는 모두 열려 있고 특허랑이의 레벨이 가장 높다 */
  const cast = (seal?: unknown) => {
    const { room, s } = game(60);
    mine(s, 'mermaid').picks.MR5 = 1;
    s.teams.p2.exp = { sheep: 20, rabbit: 20, mermaid: 40, tiger: 80 };
    syncGrowth(s, Math.random);
    s.pendingChoice = 'p1';
    room.handleChooseSkill('me', 'mermaid', 'p2', undefined, seal as Animal);
    return stateOf(room).enhance!.cooldowns.p2;
  };
  it('고른 카드의 쿨타임이 는다 — 비우거나 엉뚱한 이름이면 엔진이 고른다', () => {
    expect(cast('rabbit')).toMatchObject({ rabbit: 1, tiger: 0 });
    expect(cast()).toMatchObject({ rabbit: 0, tiger: 1 });
    expect(cast('constructor')).toMatchObject({ rabbit: 0, tiger: 1 });
  });
});
