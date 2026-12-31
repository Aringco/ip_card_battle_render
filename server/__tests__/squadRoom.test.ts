import type { ClientGameState, LobbyPlayer, ServerMessage } from 'shared';
import { ENHANCE_SETTINGS, ORDER_ROULETTE_MS } from 'shared';
import { Room } from '../room';

/** 강화전 팀전의 방(docs/TEAM_ENHANCE_ROADMAP.md §7) — 팀 자리 · 시작 조건 · 일시정지 · 항복 투표 · 나간 자리의 봇 */

interface FakeSocket { readyState: number; sent: ServerMessage[]; send(data: string): void }
function fakeSocket(): FakeSocket {
  const sent: ServerMessage[] = [];
  return { readyState: 1, sent, send(data: string) { sent.push(JSON.parse(data) as ServerMessage); } };
}
function lastOf<T extends ServerMessage['type']>(ws: FakeSocket, type: T): Extract<ServerMessage, { type: T }> | undefined {
  return ws.sent.filter(m => m.type === type).pop() as Extract<ServerMessage, { type: T }> | undefined;
}
const lobby = (ws: FakeSocket) => lastOf(ws, 'lobbyState')!;
const row = (ws: FakeSocket, name: string): LobbyPlayer => lobby(ws).players.find(p => p.nickname.includes(name))!;
function lastState(ws: FakeSocket): ClientGameState {
  for (let i = ws.sent.length - 1; i >= 0; i--) {
    const m = ws.sent[i];
    if (m.type === 'actionResult' || m.type === 'gameStart' || m.type === 'pauseState' || m.type === 'gameSnapshot') return m.state;
  }
  throw new Error('상태 없음');
}
/** 축제(카드 고르기)가 시험에 끼어들지 않게 늦춘다 */
const RULES = { ...ENHANCE_SETTINGS, festivalTurn: 999 };

function makeRoom(humans: string[], bot = false) {
  const room = new Room('ROOM', () => {});
  const ws: Record<string, FakeSocket> = {};
  humans.forEach((id, i) => {
    ws[id] = fakeSocket();
    room.addPlayer(ws[id] as never, id, id, 'player', undefined, i === 0 ? RULES : undefined, undefined, i === 0 ? 'individual' : undefined, i === 0);
  });
  if (bot) room.addBot(humans[0]);
  room.setRoomMode(humans[0], 'team');
  return { room, ws };
}
function start(room: Room, humans: string[]) {
  for (const id of humans.slice(1)) room.setReady(id, true);
  room.startGame(humans[0]);
}
const sideOf = (s: ClientGameState, id: string) => Object.keys(s.memberIds).find(k => s.memberIds[k].includes(id))!;

beforeEach(() => jest.useFakeTimers());
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

describe('대기실의 팀', () => {
  it('팀전으로 바꾸면 봇까지 두 팀에 번갈아 앉고, 개인전으로 되돌리면 팀이 걷힌다', () => {
    const { room, ws } = makeRoom(['me', 'b'], true);
    expect(lobby(ws.me).mode).toBe('individual');
    expect(lobby(ws.me).squads).toEqual(['s1', 's2']);
    expect(lobby(ws.me).players.map(p => p.squad)).toEqual(['s1', 's2', 's1']);
    room.setRoomMode('me', 'individual');
    expect(lobby(ws.me).squads).toBeUndefined();
    expect(lobby(ws.me).players.every(p => p.squad === undefined)).toBe(true);
    expect(lobby(ws.me).players).toHaveLength(3);
  });

  it('들어온 사람은 적은 팀에 앉고, 팀은 방장이 아무나 · 그 밖에는 자기만 옮긴다', () => {
    const { room, ws } = makeRoom(['me', 'b', 'c']);
    const late = fakeSocket();
    room.addPlayer(late as never, 'd', 'd', 'player');
    expect(row(ws.me, 'd').squad).toBe('s2');
    room.movePlayer('b', row(ws.me, 'c').memberId, 'player', 's2');
    expect(row(ws.me, 'c').squad).toBe('s1');
    room.movePlayer('b', row(ws.me, 'b').memberId, 'player', 's1');
    expect(row(ws.me, 'b').squad).toBe('s1');
    room.movePlayer('me', row(ws.me, 'c').memberId, 'player', 's2');
    expect(row(ws.me, 'c').squad).toBe('s2');
  });

  it('봇은 한 팀 두 명까지 — 팀을 정해 넣고, 방장이 옮긴다', () => {
    const { room, ws } = makeRoom(['me']);
    for (let i = 0; i < 2; i++) room.addBot('me', 'easy', 's1');
    expect(lobby(ws.me).players.filter(p => p.squad === 's1')).toHaveLength(2);
    expect(lastOf(ws.me, 'error')?.code).toBe('ROOM_FULL');
    room.movePlayer('me', row(ws.me, '봇 1').memberId, 'player', 's2');
    expect(row(ws.me, '봇 1').squad).toBe('s2');
  });

  it('모두 합쳐 네 명까지 — 다섯째는 관전석으로', () => {
    const { room, ws } = makeRoom(['me', 'b', 'c', 'd']);
    room.addPlayer(fakeSocket() as never, 'late', 'late', 'player');
    expect(row(ws.me, 'late').team).toBe('spectator');
    expect(row(ws.me, 'late').squad).toBeUndefined();
    room.movePlayer('me', row(ws.me, 'late').memberId, 'player', 's1');
    expect(row(ws.me, 'late').team).toBe('spectator');
    expect(lastOf(ws.me, 'error')?.code).toBe('ROOM_FULL');
  });

  it('2:2로 찬 방에서도 서로 팀을 바꿀 수 있다 — 3:1인 동안에는 시작만 막힌다', () => {
    const { room, ws } = makeRoom(['me', 'b', 'c', 'd']); // me · c = s1, b · d = s2
    room.movePlayer('c', row(ws.me, 'c').memberId, 'player', 's2');
    expect(row(ws.me, 'c').squad).toBe('s2');
    start(room, ['me', 'b', 'c', 'd']);
    expect(lastOf(ws.me, 'error')?.message).toContain('인원을 같게');
    room.movePlayer('b', row(ws.me, 'b').memberId, 'player', 's1');
    room.startGame('me');
    expect(lastOf(ws.me, 'gameStart')).toBeDefined();
  });

  it('찬 방에 사람이 들어오면 봇이 비켜 주고, 그 팀 자리에 앉아 2:2가 유지된다', () => {
    const { room, ws } = makeRoom(['me', 'b', 'c']); // me · c = s1, b = s2
    room.addBot('me');
    expect(row(ws.me, '봇 1').squad).toBe('s2');
    room.addPlayer(fakeSocket() as never, 'late', 'late', 'player');
    expect(lobby(ws.me).players.some(p => p.bot)).toBe(false);
    expect(row(ws.me, 'late')).toMatchObject({ team: 'player', squad: 's2' });
  });

  it('관전자가 팀을 고르면 그 팀의 봇이 비켜 준다', () => {
    const { room, ws } = makeRoom(['me']);
    room.addPlayer(fakeSocket() as never, 'late', 'late', 'spectator');
    room.addBot('me', 'easy', 's1'); // 봇 1 = s1
    room.addBot('me', 'easy', 's2'); room.addBot('me', 'easy', 's2'); // 봇 2 · 3 = s2
    room.movePlayer('late', row(ws.me, 'late').memberId, 'player', 's1');
    expect(row(ws.me, 'late').squad).toBe('s1');
    expect(lobby(ws.me).players.filter(p => p.bot).map(p => p.squad)).toEqual(['s2', 's2']);
  });

  it('관전석에 갔다 오면 팀에서 빠졌다가 고른 팀에 앉는다', () => {
    const { room, ws } = makeRoom(['me', 'b']);
    const b = row(ws.me, 'b').memberId;
    room.movePlayer('b', b, 'spectator');
    expect(row(ws.me, 'b').squad).toBeUndefined();
    room.movePlayer('b', b, 'player', 's1');
    expect(row(ws.me, 'b').squad).toBe('s1');
  });
});

describe('시작', () => {
  it('팀 인원이 다르거나 빈 팀이 있으면 시작할 수 없다', () => {
    const { room, ws } = makeRoom(['me', 'b', 'c']);
    start(room, ['me', 'b', 'c']);
    expect(lastOf(ws.me, 'error')?.message).toContain('인원을 같게');
    for (const id of ['b', 'c']) room.movePlayer('me', row(ws.me, id).memberId, 'player', 's1');
    room.startGame('me');
    expect(lastOf(ws.me, 'error')?.message).toContain('두 팀에 각각');
    expect(lastOf(ws.me, 'gameStart')).toBeUndefined();
  });

  it('대기실의 팀 그대로 판이 열린다', () => {
    const { room, ws } = makeRoom(['me', 'b', 'c', 'd']);
    start(room, ['me', 'b', 'c', 'd']);
    const s = lastState(ws.me);
    expect(s.squads!.s1!.sides).toEqual([sideOf(s, 'me'), sideOf(s, 'c')]);
    expect(s.squads!.s2!.sides).toEqual([sideOf(s, 'b'), sideOf(s, 'd')]);
  });

  it('나와 봇만으로도 1:1 팀전이 열린다', () => {
    const { room, ws } = makeRoom(['me'], true);
    room.startGame('me');
    expect(Object.keys(lastState(ws.me).squads!)).toEqual(['s1', 's2']);
  });
});

describe('게임 중', () => {
  const four = ['me', 'b', 'c', 'd']; // 빨강 me · c, 파랑 b · d
  function playing() {
    const r = makeRoom(four);
    start(r.room, four);
    jest.advanceTimersByTime(ORDER_ROULETTE_MS);
    return r;
  }

  it('차례 순서 룰렛이 도는 동안 판을 붙들어 둔다 — 시계는 가득 찬 채, 조작 · 일시정지 · 봇의 수는 그 뒤에', () => {
    const { room, ws } = makeRoom(four);
    start(room, four);
    const s = lastState(ws.me);
    expect(s.orderRouletteMs).toBe(ORDER_ROULETTE_MS);
    expect(s.turnRemainingMs).toBeGreaterThanOrEqual(s.turnTotalMs + ORDER_ROULETTE_MS);
    const first = s.memberIds[s.activeTeam][0];
    room.handleDrawCard(first, 'house');
    room.handlePauseRequest(first);
    expect(lastState(ws.me)).toBe(s);
    const watcher = ws[four.find(x => x !== first)!];
    room.forfeit(first, true); // 봇이 이어받아도 룰렛이 끝나야 둔다
    jest.advanceTimersByTime(ORDER_ROULETTE_MS);
    expect(lastOf(watcher, 'actionResult')?.events.some(e => e.type === 'draw') ?? false).toBe(false);
    jest.advanceTimersByTime(5000);
    expect(lastOf(watcher, 'actionResult')!.events.some(e => e.type === 'draw')).toBe(true);
    expect(lastState(watcher).orderRouletteMs).toBeUndefined();
  });

  it('일시정지는 다른 팀에게만 묻고, 횟수는 팀이 함께 쓰며, 팀원이 풀 수 있다', () => {
    const { room, ws } = playing();
    room.handlePauseRequest('me');
    expect(lastOf(ws.c, 'pauseRequest')).toBeUndefined();
    expect(lastOf(ws.b, 'pauseRequest')).toBeDefined();
    room.handlePauseRespond('b', true);
    room.handlePauseRespond('d', true);
    const s = lastState(ws.me);
    expect(s.paused && !s.pausePendingAnswer).toBe(true);
    expect(s.pauseUsed[sideOf(s, 'c')]).toBe(1);
    expect(s.pauseUsed[sideOf(s, 'b')]).toBe(0);
    room.handleResume('c');
    expect(lastState(ws.me).paused).toBe(false);
  });

  it('항복은 팀 안 과반수 — 두 명이면 둘 다 찬성해야 팀 전원이 진다', () => {
    const { room, ws } = playing();
    room.forfeit('me');
    expect(lastState(ws.me).phase).toBe('playing');
    expect(lastOf(ws.c, 'surrenderVote')).toMatchObject({ yes: 1, need: 2, voted: false });
    expect(lastOf(ws.b, 'surrenderVote')).toBeUndefined();
    room.handleSurrenderRespond('b', true); // 다른 팀의 표는 세지 않는다
    expect(lastState(ws.me).phase).toBe('playing');
    room.handleSurrenderRespond('c', true);
    const s = lastState(ws.me);
    expect(s.phase).toBe('ended');
    expect(s.squads!.s1!.finish).toEqual({ rank: 2, reason: 'forfeit' });
  });

  it('반대하거나 30초 안에 답하지 않으면 항복하지 않는다', () => {
    const { room, ws } = playing();
    room.forfeit('me');
    room.handleSurrenderRespond('c', false);
    expect(lastOf(ws.me, 'surrenderResult')).toEqual({ type: 'surrenderResult', passed: false });
    room.forfeit('me');
    jest.advanceTimersByTime(30_000);
    expect(ws.me.sent.filter(m => m.type === 'surrenderResult')).toHaveLength(2);
    expect(lastState(ws.me).phase).toBe('playing');
  });

  it('나간 사람의 자리는 봇이 이어 두고 판은 계속된다', () => {
    const { room, ws } = playing();
    const side = sideOf(lastState(ws.b), 'me');
    room.forfeit('me', true);
    const s = lastState(ws.b);
    expect(s.phase).toBe('playing');
    expect(s.teams[side].finish).toBeUndefined();
    expect(s.teams[side].members).toEqual(['🤖 me']);
    expect(lastOf(ws.me, 'leftRoom')).toBeDefined();
    // 남은 팀원 혼자면 항복이 곧바로 된다(봇은 세지 않는다)
    room.forfeit('c');
    expect(lastState(ws.b).squads!.s1!.finish?.reason).toBe('forfeit');
  });

  it('봇이 이어받은 자리의 차례가 오면 봇이 둔다', () => {
    const { room, ws } = playing();
    const first = lastState(ws.me).activeTeam;
    const id = lastState(ws.me).memberIds[first][0];
    const watcher = ws[four.find(x => x !== id)!];
    room.forfeit(id, true);
    jest.advanceTimersByTime(4000);
    expect(lastOf(watcher, 'actionResult')!.events.some(e => e.type === 'draw')).toBe(true);
  });

  it('멈춘 판에서 자기 차례인 사람이 나가도, 풀리면 봇이 이어 둔다', () => {
    const { room, ws } = playing();
    const s0 = lastState(ws.me);
    const id = s0.memberIds[s0.activeTeam][0];
    const foes = four.filter(x => (four.indexOf(x) % 2) !== (four.indexOf(id) % 2));
    const mate = four.find(x => x !== id && !foes.includes(x))!;
    room.handlePauseRequest(mate);
    for (const f of foes) room.handlePauseRespond(f, true);
    room.forfeit(id, true);
    expect(lastState(ws[mate]).paused).toBe(true);
    room.handleResume(mate);
    jest.advanceTimersByTime(4000);
    expect(lastOf(ws[mate], 'actionResult')!.events.some(e => e.type === 'draw')).toBe(true);
  });
});
