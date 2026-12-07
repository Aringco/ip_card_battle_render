import type { ClientGameState, GameEvent, ServerMessage, SideId } from 'shared';
import { PLACES } from 'shared';
import { isDemoRequest } from '../demo/trigger';
import { Room } from '../room';
import { SettleGate } from '../room/settleGate';
import { CPU_SKILL_THINK_MIN_MS } from '../room/types';
import { SETTLE_WAIT_EXTRA_MS, settleGraceMs } from '../settleTiming';

/**
 * 화면의 연출이 끝나기를 기다리는 문(2026-12-06) — 다음 수(봇 · 사람 · 시간초과)는 짐작한 연출 길이(settleGraceMs)와 화면이
 * "연출 끝남"(settled)을 알려 온 순간 중 늦은 쪽까지 붙든다. 예전에는 짐작만 해서, 화면이 그보다 느리면 봇의 다음 수가 연출
 * 도중에 와 짝이 상대 카드로 날아가는 연출이 통째로 사라졌다.
 */

jest.mock('../demo/trigger', () => ({ isDemoRequest: jest.fn(() => false) }));

interface FakeSocket { readyState: number; sent: ServerMessage[]; send(data: string): void }
function fakeSocket(): FakeSocket {
  const sent: ServerMessage[] = [];
  return { readyState: 1, sent, send(data: string) { sent.push(JSON.parse(data) as ServerMessage); } };
}
function results(ws: FakeSocket) {
  return ws.sent.filter((m): m is Extract<ServerMessage, { type: 'actionResult' }> => m.type === 'actionResult');
}
function lastState(ws: FakeSocket): ClientGameState {
  for (let i = ws.sent.length - 1; i >= 0; i--) {
    const m = ws.sent[i];
    if (m.type === 'actionResult' || m.type === 'gameStart' || m.type === 'pauseState' || m.type === 'gameSnapshot') return m.state;
  }
  throw new Error('상태 없음');
}
const sideOf = (s: ClientGameState, id: string): SideId => Object.keys(s.memberIds).find(k => s.memberIds[k].includes(id))!;

beforeEach(() => {
  jest.useFakeTimers();
  (isDemoRequest as jest.Mock).mockReturnValue(false);
  jest.spyOn(Math, 'random').mockReturnValue(0); // 봇이 생각하는 시간 = 최솟값
});
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); jest.restoreAllMocks(); });

describe('SettleGate', () => {
  it('settled를 보낸 적 없는 연결은 기다리지 않는다(옛 화면 · 부하 시험 · 가짜 ws)', () => {
    const gate = new SettleGate();
    gate.begin(['a'], 1000);
    expect(gate.isOpen()).toBe(true);
  });

  it('보내는 화면은 그 번호를 알려 올 때까지 — 상한(짐작 + SETTLE_WAIT_EXTRA_MS)까지만', () => {
    const late: boolean[] = [];
    const gate = new SettleGate(l => late.push(l));
    gate.settled('a', 0);
    gate.begin(['a'], 1000);
    const fired = jest.fn();
    gate.wait(fired);
    jest.advanceTimersByTime(1000 + SETTLE_WAIT_EXTRA_MS - 1);
    expect(fired).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(fired).toHaveBeenCalledTimes(1);
    expect(late).toEqual([true]);
  });

  it('지난 번호의 settled는 세지 않는다', () => {
    const gate = new SettleGate();
    gate.settled('a', 0);
    gate.begin(['a'], 1000);
    gate.settled('a', 0);
    expect(gate.isOpen()).toBe(false);
    gate.settled('a', 1);
    expect(gate.isOpen()).toBe(true);
  });

  it('멈춘 동안은 상한 시계도 멈추고, 그사이 열려도 재개한 뒤에 푼다', () => {
    const gate = new SettleGate();
    gate.settled('a', 0);
    gate.begin(['a'], 1000);
    const fired = jest.fn();
    gate.wait(fired);
    jest.advanceTimersByTime(500);
    gate.freeze();
    jest.advanceTimersByTime(60_000);
    expect(fired).not.toHaveBeenCalled();
    gate.thaw();
    jest.advanceTimersByTime(500 + SETTLE_WAIT_EXTRA_MS - 1);
    expect(fired).not.toHaveBeenCalled();
    gate.freeze();
    gate.settled('a', 1);
    expect(fired).not.toHaveBeenCalled();
    gate.thaw();
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it('끊긴 화면은 기다리지 않는다', () => {
    const gate = new SettleGate();
    gate.settled('a', 0);
    gate.begin(['a'], 1000);
    const fired = jest.fn();
    gate.wait(fired);
    gate.forget('a');
    expect(fired).toHaveBeenCalledTimes(1);
  });
});

describe('봇은 화면이 연출을 다 보인 뒤에 둔다', () => {
  /** 나 + 봇(보통) 개인전 1:1 — 봇이 장소를 뽑은 결과가 막 도착한 순간까지 진행한다 */
  function toBotDraw(opts: { reports: boolean }) {
    const ws = fakeSocket();
    const room = new Room('ROOM', () => {});
    room.addPlayer(ws as never, 'me', '나', 'player', undefined, undefined, undefined, 'individual', false);
    room.addBot('me');
    room.startGame('me');
    const settle = () => { if (opts.reports) room.handleSettled('me', lastState(ws).settleSeq!); };
    settle();
    const me = sideOf(lastState(ws), 'me');
    for (let i = 0; i < 400; i++) {
      const s = lastState(ws);
      const last = results(ws).at(-1);
      if (last && last.events.some(e => e.type === 'draw') && last.state.pendingChoice !== null && last.state.pendingChoice !== me) return { ws, room, me, grace: settleGraceMs(last.events as GameEvent[]) };
      if (s.activeTeam === me && s.pendingChoice === null) {
        room.handleDrawCard('me', PLACES.find(p => p !== s.lastPlace)!);
        settle();
      } else if (s.pendingChoice === me) {
        room.handlePassSkill('me');
        settle();
      } else jest.advanceTimersByTime(100);
    }
    throw new Error('봇이 뽑지 않았다');
  }

  it('화면이 늦게 끝나면 그 순간부터 생각할 시간을 센다', () => {
    const { ws, room, grace } = toBotDraw({ reports: true });
    const before = results(ws).length;
    jest.advanceTimersByTime(grace + CPU_SKILL_THINK_MIN_MS + 2000); // 예전이면 이미 뒀다
    expect(results(ws).length).toBe(before);
    room.handleSettled('me', lastState(ws).settleSeq!);
    jest.advanceTimersByTime(CPU_SKILL_THINK_MIN_MS - 1);
    expect(results(ws).length).toBe(before);
    jest.advanceTimersByTime(1);
    expect(results(ws).length).toBe(before + 1);
  });

  it('화면이 끝내 알려 오지 않으면 상한에서 둔다', () => {
    const { ws, grace } = toBotDraw({ reports: true });
    const before = results(ws).length;
    jest.advanceTimersByTime(grace + SETTLE_WAIT_EXTRA_MS + CPU_SKILL_THINK_MIN_MS - 1);
    expect(results(ws).length).toBe(before);
    jest.advanceTimersByTime(1);
    expect(results(ws).length).toBe(before + 1);
  });

  it('알려 오지 않는 화면(옛 화면)이면 예전처럼 짐작한 시간만 기다린다', () => {
    const { ws, grace } = toBotDraw({ reports: false });
    const before = results(ws).length;
    jest.advanceTimersByTime(grace + CPU_SKILL_THINK_MIN_MS - 1);
    expect(results(ws).length).toBe(before);
    jest.advanceTimersByTime(1);
    expect(results(ws).length).toBe(before + 1);
  });

  it('기다리는 동안 멈추면 멈춘 시간은 상한에 들지 않는다', () => {
    const { ws, room, grace } = toBotDraw({ reports: true });
    const before = results(ws).length;
    jest.advanceTimersByTime(grace + 1000);
    room.handlePauseRequest('me');
    expect(lastState(ws).paused).toBe(true);
    jest.advanceTimersByTime(120_000);
    room.handleResume('me');
    expect(lastState(ws).paused).toBe(false);
    jest.advanceTimersByTime(SETTLE_WAIT_EXTRA_MS - 2000);
    expect(results(ws).length).toBe(before);
    room.handleSettled('me', lastState(ws).settleSeq!);
    jest.advanceTimersByTime(CPU_SKILL_THINK_MIN_MS);
    expect(results(ws).length).toBe(before + 1);
  });
});

describe('사람의 조작도 다른 화면의 연출이 끝날 때까지 붙든다', () => {
  it('상대 화면이 아직 연출 중이면 장소 클릭을 붙들었다가 한 번만 처리한다', () => {
    const wsA = fakeSocket();
    const wsB = fakeSocket();
    const room = new Room('ROOM', () => {});
    room.addPlayer(wsA as never, 'a', '가', 'player', undefined, undefined, undefined, 'individual', false);
    room.addPlayer(wsB as never, 'b', '나', 'player');
    room.setReady('b', true);
    room.startGame('a');
    const s0 = lastState(wsA);
    room.handleSettled('a', s0.settleSeq!);
    room.handleSettled('b', s0.settleSeq!);
    const first = s0.memberIds[s0.activeTeam][0];
    const second = first === 'a' ? 'b' : 'a';
    // 첫 사람이 뽑고 기술 단계를 넘긴다 — 두 화면 모두 그 연출을 다 본다
    room.handleDrawCard(first, PLACES[0]);
    room.handleSettled('a', lastState(wsA).settleSeq!);
    room.handleSettled('b', lastState(wsA).settleSeq!);
    room.handlePassSkill(first);
    // 두 번째 사람은 자기 화면이 끝났지만 첫 사람의 화면은 아직 연출 중이다
    room.handleSettled(second, lastState(wsA).settleSeq!);
    const before = results(wsA).length;
    room.handleDrawCard(second, PLACES.find(p => p !== lastState(wsA).lastPlace)!);
    room.handleDrawCard(second, PLACES.find(p => p !== lastState(wsA).lastPlace)!); // 두 번 눌러도 하나만 붙든다
    expect(results(wsA).length).toBe(before);
    room.handleSettled(first, lastState(wsA).settleSeq!);
    expect(results(wsA).length).toBe(before + 1);
    expect(results(wsA).at(-1)!.events.some(e => e.type === 'draw')).toBe(true);
    jest.advanceTimersByTime(SETTLE_WAIT_EXTRA_MS * 2);
    expect(results(wsA).filter(r => r.events.some(e => e.type === 'draw')).length).toBe(2);
  });
});
