import type { ClientGameState, LobbyPlayer, ServerMessage } from 'shared';
import { ENHANCE_SETTINGS } from 'shared';
import { isDemoRequest } from '../demo/trigger';
import { Room } from '../room';

/**
 * 통합 설정창의 방(2026-12-04) — 혼자 놀기 · 다같이 놀기를 가르지 않는다. 개인전 방이면 어디나 봇을 섞을 수 있고,
 * 방장이 개인전 ↔ 팀전을 바꾸며, 이름은 방 안에서 정한다. 사람이 하나뿐인 판만 혼자 놀기 규칙(일시정지 무제한)을 쓴다.
 */

jest.mock('../demo/trigger', () => ({ isDemoRequest: jest.fn(() => false) }));
const demoRequest = isDemoRequest as jest.Mock;

interface FakeSocket { readyState: number; sent: ServerMessage[]; send(data: string): void }
function fakeSocket(): FakeSocket {
  const sent: ServerMessage[] = [];
  return { readyState: 1, sent, send(data: string) { sent.push(JSON.parse(data) as ServerMessage); } };
}
function lastOf<T extends ServerMessage['type']>(ws: FakeSocket, type: T): Extract<ServerMessage, { type: T }> | undefined {
  for (let i = ws.sent.length - 1; i >= 0; i--) if (ws.sent[i].type === type) return ws.sent[i] as Extract<ServerMessage, { type: T }>;
  return undefined;
}
function lobby(ws: FakeSocket): LobbyPlayer[] { return lastOf(ws, 'lobbyState')!.players; }
function lastState(ws: FakeSocket): ClientGameState {
  for (let i = ws.sent.length - 1; i >= 0; i--) {
    const m = ws.sent[i];
    if (m.type === 'actionResult' || m.type === 'gameStart' || m.type === 'pauseState' || m.type === 'gameSnapshot') return m.state;
  }
  throw new Error('상태 없음');
}

/** 카드를 눌러 연 방 — 나 + 봇 하나 */
function makeRoom(enhance = false) {
  const ws = fakeSocket();
  const room = new Room('ROOM', () => {});
  room.addPlayer(ws as never, 'me', '나', 'player', undefined, enhance ? ENHANCE_SETTINGS : undefined, undefined, 'individual', enhance);
  room.addBot('me');
  return { ws, room };
}
function join(room: Room, id: string, name: string) {
  const ws = fakeSocket();
  expect(room.addPlayer(ws as never, id, name, 'player')).toBe('ok');
  return ws;
}

beforeEach(() => { jest.useFakeTimers(); demoRequest.mockReturnValue(false); });
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

describe('사람과 봇이 섞인 개인전', () => {
  it('봇이 있는 방에 친구가 들어올 수 있다 — 혼자 놀기 방 표시가 없다', () => {
    const { ws, room } = makeRoom();
    join(room, 'friend', '친구');
    expect(lastOf(ws, 'lobbyState')!.solo).toBeUndefined();
    expect(lobby(ws).map(p => p.bot ?? '사람')).toEqual(['사람', 'normal', '사람']);
  });

  it('찬 방에 사람이 들어오면 나중에 넣은 봇부터 비켜 주고, 봇이 없으면 관전석에 앉는다', () => {
    const { ws, room } = makeRoom();
    room.addBot('me'); room.addBot('me'); // 나 + 봇 셋 = 네 명
    const bots = () => lobby(ws).filter(p => p.bot).map(p => p.nickname);
    expect(bots()).toEqual(['🤖 봇 1', '🤖 봇 2', '🤖 봇 3']);
    join(room, 'f1', '친구1');
    expect(bots()).toEqual(['🤖 봇 1', '🤖 봇 2']);
    join(room, 'f2', '친구2');
    join(room, 'f3', '친구3');
    expect(bots()).toEqual([]);
    expect(lobby(ws).map(p => p.team)).toEqual(['player', 'player', 'player', 'player']);
    join(room, 'f4', '친구4');
    expect(lobby(ws).find(p => p.nickname === '친구4')!.team).toBe('spectator');
  });

  it('방장이 아니면 봇을 넣을 수 없다', () => {
    const { ws, room } = makeRoom();
    join(room, 'friend', '친구');
    room.addBot('friend');
    expect(lobby(ws).filter(p => p.bot)).toHaveLength(1);
  });

  it.each([false, true])('사람 둘 + 봇 둘 — 봇이 스스로 두며 순위까지 간다(강화 %s)', enhance => {
    const { ws, room } = makeRoom(enhance);
    room.addBot('me', 'easy');
    join(room, 'friend', '친구');
    room.setReady('friend', true);
    room.startGame('me');
    expect(lastOf(ws, 'gameStart')).toBeDefined();
    expect(lastState(ws).pauseUnlimited).toBeFalsy();
    // 강화전은 턴 제한이 없어, 자리를 비운 사람 둘만 남으면 끝나지 않는다 — 봇의 순위가 모두 정해지는 것까지 본다(p2 · p3이 봇)
    const botsDone = () => lastState(ws).phase === 'ended' || ['p2', 'p3'].every(side => lastState(ws).teams[side].finish);
    for (let i = 0; i < 3000 && !botsDone(); i++) jest.advanceTimersByTime(5_000);
    expect(botsDone()).toBe(true);
  });

  it('사람이 둘이면 일시정지를 묻고, 봇은 답할 사람에 들지 않는다', () => {
    const { ws, room } = makeRoom();
    const friend = join(room, 'friend', '친구');
    room.setReady('friend', true);
    room.startGame('me');
    room.handlePauseRequest('me');
    expect(lastOf(friend, 'pauseRequest')).toBeDefined();
    room.handlePauseRespond('friend', true);
    expect(lastState(ws).paused).toBe(true);
  });

  it('사람이 하나면 혼자 놀기다 — 일시정지 무제한', () => {
    const { ws, room } = makeRoom();
    room.startGame('me');
    expect(lastState(ws).pauseUnlimited).toBe(true);
  });
});

describe('개인전 ↔ 팀전', () => {
  it('팀전으로 바꾸면 봇이 빠지고 사람이 두 팀에 번갈아 앉는다', () => {
    const { ws, room } = makeRoom();
    join(room, 'friend', '친구');
    room.setRoomMode('me', 'team');
    const ls = lastOf(ws, 'lobbyState')!;
    expect(ls.mode).toBe('team');
    expect(ls.players.map(p => p.team)).toEqual(['A', 'B']);
    expect(ls.players.some(p => p.bot)).toBe(false);
    expect(ls.teamNames.A).toBeTruthy();
    expect(ls.teamNames.B).toBeTruthy();
    expect(ls.teamNames.A).not.toBe(ls.teamNames.B);
    room.setReady('friend', true);
    room.startGame('me');
    expect(lastState(ws).phase).toBe('playing');
    expect(lastState(ws).mode).toBe('team');
  });

  it('혼자 팀전이면 시작할 수 없고, 개인전으로 돌아오면 봇이 다시 앉는다', () => {
    const { ws, room } = makeRoom();
    room.setRoomMode('me', 'team');
    room.startGame('me');
    expect(lastOf(ws, 'error')!.code).toBe('CANNOT_START');
    room.setRoomMode('me', 'individual');
    expect(lobby(ws)).toHaveLength(2);
    expect(lobby(ws)[1].bot).toBe('normal');
    expect(lobby(ws)[0].color).toBeDefined();
    room.startGame('me');
    expect(lastState(ws).mode).toBe('individual');
  });

  it('강화 방의 팀전은 개인전 방에 팀을 얹은 것이다 · 방장만 바꾼다', () => {
    const { ws, room } = makeRoom(true);
    room.setRoomMode('me', 'team');
    expect(lastOf(ws, 'lobbyState')!.mode).toBe('individual');
    expect(lastOf(ws, 'lobbyState')!.squads).toHaveLength(2);
    const plain = makeRoom();
    join(plain.room, 'friend', '친구');
    plain.room.setRoomMode('friend', 'team');
    expect(lastOf(plain.ws, 'lobbyState')!.mode).toBe('individual');
  });
});

describe('방 안에서 이름 정하기', () => {
  it('바꾸고, 겹치면 거절하고, 비우면 무작위', () => {
    const { ws, room } = makeRoom();
    const friend = join(room, 'friend', '친구');
    room.setNickname('friend', '나');
    expect(lastOf(friend, 'error')!.code).toBe('NICKNAME_TAKEN');
    room.setNickname('friend', '  새친구 ');
    expect(lobby(ws).some(p => p.nickname === '새친구')).toBe(true);
    room.setNickname('friend', '   ');
    expect(lobby(ws).every(p => p.nickname.length > 0)).toBe(true);
  });
});

describe('시연', () => {
  it('일반전 팀전 방에 방장 혼자 — 이름 짝이 맞으면 켜지고, 아니면 평소처럼 막힌다', () => {
    const { ws, room } = makeRoom();
    room.setRoomMode('me', 'team');
    demoRequest.mockReturnValue(true);
    room.startGame('me');
    const s = lastState(ws);
    expect(s.demo).toBeDefined();
    expect(s.phase).toBe('playing');
    expect(lobby(ws)[0].team).toBe('A');
  });

  it('친구가 있으면 켜지지 않는다', () => {
    const { ws, room } = makeRoom();
    join(room, 'friend', '친구');
    room.setRoomMode('me', 'team');
    room.setReady('friend', true);
    demoRequest.mockReturnValue(true);
    room.startGame('me');
    expect(lastState(ws).demo).toBeFalsy();
  });

  it('예전 들어가는 길(혼자 놀기)과 첫 화면이 같다', () => {
    demoRequest.mockReturnValue(true);
    const oldWs = fakeSocket();
    const old = new Room('OLDR', () => {});
    old.addSoloPlayer(oldWs as never, 'me', '나', '우리 팀');
    old.startSoloGame();
    const { ws, room } = makeRoom();
    room.setRoomMode('me', 'team');
    room.setTeamName('me', 'A', '우리 팀');
    room.startGame('me');
    const view = (s: ClientGameState) => ({
      demo: s.demo, turn: s.turn, active: s.activeTeam, first: s.startingTeam, names: s.teamNames,
      settings: s.settings, unlimited: s.pauseUnlimited, hp: [s.teams.A.hp, s.teams.B.hp], members: [s.teams.A.members, s.teams.B.members],
      cards: Object.values(s.stacks).flat().map(c => [c.animal, c.num]),
    });
    expect(view(lastState(ws))).toEqual(view(lastState(oldWs)));
  });
});

describe('팀전 자리', () => {
  it('자리를 고르지 않고 들어오면 사람이 적은 팀에 앉는다', () => {
    const { ws, room } = makeRoom();
    room.setRoomMode('me', 'team');
    ['가', '나나', '다'].forEach((n, i) => join(room, `f${i}`, n));
    expect(lobby(ws).map(p => p.team)).toEqual(['A', 'A', 'B', 'B']);
  });
});
