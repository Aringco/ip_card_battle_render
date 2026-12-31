import { initIndividualGame } from '../engine/turnManager';
import { resolveRanks } from '../engine/ranking';
import { processPass, processPlayerAction, processSkillChoice } from '../engine/gameEngine';
import { DEFAULT_SETTINGS, ENHANCE_SETTINGS, ENHANCE_TARGET_SCORE_MAX, PLAYER_COLORS, THRESHOLDS, maxTurnOf, needsTarget } from 'shared';
import type { Animal, GameEvent, GameState, ServerMessage, SideId } from 'shared';
import { Room } from '../room';

// 개인전 '강화' 방(2026-10-30) — 혼자 놀기 카드 강화의 규칙을 개인전 엔진에 얹은 판.
// 패턴은 individual.test.ts · enhance.test.ts와 같다(결정론적 RNG, 시작 공유 카드 걷기, 레벨을 직접 세팅).

const rng0 = () => 0;

function make(n: number, overrides: Partial<typeof ENHANCE_SETTINGS> = {}): GameState {
  const players = Array.from({ length: n }, (_, i) => ({ side: `p${i + 1}`, nickname: `플레이어${i + 1}`, color: PLAYER_COLORS[i].id }));
  const state = initIndividualGame(players, rng0, { ...ENHANCE_SETTINGS, targetScore: 200, festivalTurn: 999, cardUnlock: 'start', ...overrides }, true);
  state.stacks = { sheep: [], rabbit: [], mermaid: [], tiger: [] };
  return state;
}

function setLevel(state: GameState, side: SideId, animal: Animal, level: number): void {
  state.teams[side].exp[animal] = THRESHOLDS[animal] * (level - 1);
}

function toChoice(state: GameState): SideId {
  state.pendingChoice = state.activeTeam;
  return state.activeTeam;
}

const ofType = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

describe('개인전 강화 — 시작', () => {
  it('선 플레이어 [앞] = 대기실 목록 위부터 · [뒤] = 아래부터 거꾸로 · 무작위 = 섞는다(2026-11-29)', () => {
    expect(make(4, { firstTeam: 'A' }).turnOrder).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(make(4, { firstTeam: 'B' }).turnOrder).toEqual(['p4', 'p3', 'p2', 'p1']);
    expect(make(4, { firstTeam: 'B' }).activeTeam).toBe('p4');
    const shuffled = make(4, { firstTeam: 'random' }).turnOrder;
    expect([...shuffled].sort()).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(shuffled).not.toEqual(['p1', 'p2', 'p3', 'p4']);
    // 일반 개인전은 그 칸이 없어 언제나 섞는다
    const players = Array.from({ length: 4 }, (_, i) => ({ side: `p${i + 1}`, nickname: `n${i}`, color: PLAYER_COLORS[i].id }));
    expect(initIndividualGame(players, rng0, { ...DEFAULT_SETTINGS, firstTeam: 'A' }).turnOrder).toEqual(shuffled);
  });

  it('모든 편이 강화 상태(쿨타임 0 · 약화 없음 · 지속 효과 없음)로 시작하고, 턴 제한이 없다', () => {
    const s = make(4);
    expect(s.mode).toBe('individual');
    expect(Object.keys(s.enhance!.cooldowns).sort()).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(s.enhance!.weak.p3).toEqual({ turns: 0, pct: 0 });
    expect(s.enhance!.bleed.p4).toEqual({ turns: 0, amount: 0 });
    expect(maxTurnOf(s)).toBe(Infinity);
    for (const side of s.turnOrder) expect(s.teams[side].hp).toBe(200);
  });

  it('목표 점수 상한은 강화 판의 것이다', () => {
    expect(make(3, { targetScore: 1e9 }).settings.targetScore).toBe(ENHANCE_TARGET_SCORE_MAX);
  });

  it('한 차례 기술 장수 — 4명은 1장부터, 5명 이상은 처음부터 2장(15턴마다 늘어나는 것과 큰 쪽)', () => {
    expect(make(4).skillsPerTurn).toBe(1);
    expect(make(5).skillsPerTurn).toBe(2);
  });
});

describe('개인전 강화 — 대상', () => {
  it('디자인어는 상대에게 거는 능력을 고른 뒤부터 대상을 골라야 한다 — 대상 없이 보내면 무시된다', () => {
    const s = make(3);
    const me = toChoice(s);
    const picks = s.enhance!.tree[me].cards.mermaid.picks;
    picks.M7 = 1; // 여운은 나에게만
    expect(needsTarget(s, 'mermaid', me)).toBe(false);
    picks.M1 = 1; // 약화
    picks.M5 = 1; // 배율 깎기
    expect(needsTarget(s, 'mermaid', me)).toBe(true);

    const [foe, other] = s.turnOrder.filter(x => x !== me);
    s.teams[foe].pendingMultiplier = 2;
    s.teams[other].pendingMultiplier = 2;
    expect(processSkillChoice(s, 'mermaid').events).toEqual([]);

    const ev = processSkillChoice(s, 'mermaid', foe).events[0];
    expect(ev).toMatchObject({ type: 'skillApplied', target: foe });
    expect(s.teams[foe].pendingMultiplier).toBe(1.5);
    expect(s.enhance!.weak[foe].pct).toBe(10);
    // 고르지 않은 사람에게는 아무 일도 없다
    expect(s.teams[other].pendingMultiplier).toBe(2);
    expect(s.enhance!.weak[other].pct).toBe(0);
  });

  it('특허랑이의 출혈은 고른 사람에게만 걸리고, 그 사람의 차례가 끝날 때 든다', () => {
    const s = make(3);
    const me = toChoice(s);
    s.enhance!.tree[me].cards.tiger.picks.T2 = 1; // 60 · 출혈 2턴(턴당 15% = 9)
    const foe = s.turnOrder.find(x => x !== me)!;
    processSkillChoice(s, 'tiger', foe);
    expect(s.enhance!.bleed[foe]).toMatchObject({ turns: 2, amount: 9 });
    const hpBefore = s.teams[foe].hp;
    // 차례가 foe에게 올 때까지 넘긴다 — foe의 차례가 끝나는 순간 한 번
    while (s.activeTeam !== foe) {
      toChoice(s);
      processPass(s);
    }
    expect(s.teams[foe].hp).toBe(hpBefore);
    toChoice(s);
    const tick = ofType(processPass(s).events, 'enhanceTick');
    expect(tick).toEqual([expect.objectContaining({ team: foe, kind: 'bleed', amount: 9 })]);
    expect(s.teams[foe].hp).toBe(hpBefore - 9);
  });
});

describe('개인전 강화 — 순위', () => {
  it('출혈로 체력이 0이 되면 꼴찌로 순위가 정해지고, 판은 나머지로 계속된다', () => {
    const s = make(3);
    const me = s.activeTeam;
    s.teams[me].hp = 10;
    s.enhance!.bleed[me] = { turns: 2, amount: 20 };
    toChoice(s);
    const events = processPass(s).events;
    expect(ofType(events, 'ranked')).toEqual([expect.objectContaining({ team: me, rank: 3, reason: 'out' })]);
    expect(s.phase).toBe('playing');
    expect(s.activeTeam).not.toBe(me);
  });

  it('짝(상표토끼)이 맞아도 기술은 발동하지 않는다 — 승리선 바로 아래여도 순위가 정해지지 않고 기술 단계로 간다(2026-10-31 짝 효과 해제)', () => {
    const s = make(3, { targetScore: 25 });
    const me = s.activeTeam;
    s.teams[me].hp = 49;
    // 오두막은 rng0이면 한 장 · 첫 동물(상표토끼)이 나온다 — 깔린 상표토끼 한 장과 짝이 맞는다
    s.stacks.rabbit = [{ id: 9001, animal: 'rabbit', num: 1, collectedBy: null }];
    s.stacks.tiger = [{ id: 9002, animal: 'tiger', num: 1, collectedBy: null }]; // 싹쓸이를 피하는 구경꾼
    const { events } = processPlayerAction(s, 'house', rng0);
    expect(ofType(events, 'collect')[0]).toMatchObject({ team: me, animal: 'rabbit' });
    expect(ofType(events, 'skillApplied')).toEqual([]);
    expect(ofType(events, 'ranked')).toEqual([]);
    expect(s.teams[me].hp).toBe(49);
    expect(s.pendingChoice).toBe(me);
  });
});

describe('개인전 강화 방', () => {
  function fakeWs() {
    const sent: ServerMessage[] = [];
    return { sent, ws: { readyState: 1, send: (d: string) => sent.push(JSON.parse(d)) } as unknown as import('ws').WebSocket };
  }

  it('강화 방은 강화 규칙(체력은 언제나 900)으로 맞추고, 대기실 상태에 enhance를 싣고, 강화 판으로 시작한다', () => {
    jest.useFakeTimers();
    try {
      const room = new Room('TEST', () => {});
      const host = fakeWs();
      room.addPlayer(host.ws, 'h', '방장', 'player', undefined, { ...ENHANCE_SETTINGS, targetScore: 2500 }, undefined, 'individual', true);
      const lobby = host.sent.filter(m => m.type === 'lobbyState').at(-1) as Extract<ServerMessage, { type: 'lobbyState' }>;
      expect(lobby.enhance).toBe(true);
      expect(lobby.settings.targetScore).toBe(900);

      // 방장이 다른 값을 보내도 그대로다
      room.updateSettings('h', { targetScore: 2000 });
      const after = host.sent.filter(m => m.type === 'lobbyState').at(-1) as Extract<ServerMessage, { type: 'lobbyState' }>;
      expect(after.settings.targetScore).toBe(900);

      const guest = fakeWs();
      room.addPlayer(guest.ws, 'g', '손님', 'A');
      room.setReady('g', true);
      room.startGame('h');
      const start = host.sent.find(m => m.type === 'gameStart') as Extract<ServerMessage, { type: 'gameStart' }>;
      expect(start.state.mode).toBe('individual');
      expect(start.state.enhance).toBeTruthy();
      expect(start.state.settings.targetScore).toBe(900);
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it('팀전 방에 enhance를 보내도 무시한다', () => {
    const room = new Room('TEST', () => {});
    const host = fakeWs();
    room.addPlayer(host.ws, 'h', '방장', 'A', undefined, undefined, undefined, 'team', true);
    const lobby = host.sent.filter(m => m.type === 'lobbyState').at(-1) as Extract<ServerMessage, { type: 'lobbyState' }>;
    expect(lobby.enhance).toBe(false);
  });
});

describe('개인전 강화 — 승리 방식(2026-11-17)', () => {
  it('번영전: 체력 0인 사람은 탈락하지 않는다 · 섬멸전: 승리선에 닿아도 1위가 정해지지 않는다', () => {
    const s = make(3, { winMode: 'recovery' });
    for (const side of s.turnOrder) s.teams[side].hp = 0;
    expect(resolveRanks(s)).toEqual([]);
    expect(s.phase).toBe('playing');

    const t = make(3, { winMode: 'annihilate' });
    t.teams[t.turnOrder[0]].hp = 10_000;
    expect(resolveRanks(t)).toEqual([]);
    t.teams[t.turnOrder[1]].hp = 0;
    expect(resolveRanks(t)).toEqual([expect.objectContaining({ type: 'ranked', team: t.turnOrder[1], rank: 3, reason: 'out' })]);
  });
});

describe('일반 개인전 — 승리 방식(2026-11-17)', () => {
  it('강화가 아닌 개인전에서도 번영전 · 섬멸전이 먹는다', () => {
    const players = [0, 1, 2].map(i => ({ side: `p${i + 1}`, nickname: `P${i}`, color: PLAYER_COLORS[i].id }));
    const s = initIndividualGame(players, rng0, { ...DEFAULT_SETTINGS, targetScore: 100, winMode: 'recovery' }, false);
    expect(s.enhance).toBeFalsy();
    s.teams[s.turnOrder[1]].hp = 0;
    expect(resolveRanks(s)).toEqual([]);

    const t = initIndividualGame(players, rng0, { ...DEFAULT_SETTINGS, targetScore: 100, winMode: 'annihilate' }, false);
    t.teams[t.turnOrder[0]].hp = 10_000;
    expect(resolveRanks(t)).toEqual([]);
  });
});
