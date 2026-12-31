import { ACORN_CARDS, ACORN_SQUAD_CARDS, ENHANCE_SETTINGS, PLAYER_COLORS, acornCardLines, acornSideOf, acornStats, squadChoiceOf } from 'shared';
import type { GameEvent, GameState, SideId, SquadId } from 'shared';
import { processAcornPick, processAcornReroll, processPass, processSkillChoice } from '../engine/gameEngine';
import { openAcornFestivalIfDue } from '../engine/acorn';
import { settleStacks } from '../engine/drawCard';
import { resolveSquads } from '../engine/squads';
import { advanceTurn, initIndividualGame } from '../engine/turnManager';
import type { SquadChoice } from '../engine/squadCards';

// 팀전 전용 도토리 카드(docs/TEAM_ENHANCE_ROADMAP.md §5-2 · §5-3)
const HP = 400;
/** p1 · p2 = 팀 1, p3 · p4 = 팀 2(teams가 3이면 p5 · p6 = 팀 3) — 차례는 앉은 순서 */
function game(teams = 2): GameState {
  const players = Array.from({ length: teams * 2 }, (_, i) => ({
    side: `p${i + 1}`, nickname: `사람${i + 1}`, color: PLAYER_COLORS[i].id, squad: `s${Math.floor(i / 2) + 1}` as SquadId,
  }));
  const state = initIndividualGame(players, () => 0.999, { ...ENHANCE_SETTINGS, targetScore: HP, festivalTurn: 999, secondComp: 'off', cardUnlock: 'start' }, true);
  // 넉넉한 게이지(한 사람 2칸의 절반) — 기본값(한 사람 1칸)이면 두 명 팀은 한 번 쓰러져도 끝난다
  for (const sq of Object.values(state.squads!)) Object.assign(sq!, { gauge: sq!.sides.length, gaugeMax: sq!.sides.length * 2 });
  return state;
}
/** side가 그 카드를 고른다 */
function take(state: GameState, side: SideId, id: string, choice: SquadChoice = {}) {
  state.enhance!.acorn!.offer = { no: 1, tier: 2, options: { [side]: [id] }, picked: { [side]: null } };
  const e = processAcornPick(state, side, id, () => 0, choice).events[0] as Extract<GameEvent, { type: 'acornPicked' }>;
  expect(e).toMatchObject({ type: 'acornPicked', closed: true });
  return e.gains;
}
const down = (state: GameState, side: SideId, by?: SideId) => { state.teams[side].hp = 0; return resolveSquads(state, () => by); };
const reach = (state: GameState, side: SideId) => { state.teams[side].hp = HP * 2; return resolveSquads(state); };
const order = (state: GameState, laps: number) => {
  const seen: SideId[] = [];
  for (let i = 0; i < state.turnOrder.length * laps; i++) { seen.push(state.activeTeam); advanceTurn(state, () => 0.4); }
  return seen.map(s => s.slice(1)).join('');
};

describe('카드 목록', () => {
  it('22장 — id · 이름이 기존 카드와 겹치지 않고 문구가 있다', () => {
    const all = [...ACORN_CARDS, ...ACORN_SQUAD_CARDS];
    expect([ACORN_SQUAD_CARDS.length, new Set(all.map(c => c.id)).size, ACORN_SQUAD_CARDS.filter(c => ACORN_CARDS.some(o => o.name === c.name)).map(c => c.name)]).toEqual([22, all.length, []]);
    for (const c of ACORN_SQUAD_CARDS) for (const l of acornCardLines(c.id)) expect(l).toMatch(/\S/);
  });
  it('단계별 장수 — 작은 3 · 은빛 7 · 황금 5 · 무지개빛 3 · 다이아 4', () => {
    expect([1, 2, 3, 4, 0].map(t => ACORN_SQUAD_CARDS.filter(c => c.tier === t).length)).toEqual([3, 7, 5, 3, 4]);
  });
  it('대상을 고르는 카드는 넷', () => {
    expect(ACORN_SQUAD_CARDS.filter(c => squadChoiceOf(c.fx)).map(c => `${c.id}:${squadChoiceOf(c.fx)}`)).toEqual(['sq04:squad', 'sq06:squad', 'sq08:ally', 'sq13:squad']);
  });
});

describe('후보', () => {
  it('팀전은 네 장이고, 팀전 전용 카드는 팀원끼리 겹치지 않는다', () => {
    let seed = 3;
    const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    let special = 0;
    for (let n = 0; n < 300; n++) {
      const s = game(); s.settings = { ...s.settings, festivalTurn: 1 };
      openAcornFestivalIfDue(s, rng);
      const opt = s.enhance!.acorn!.offer!.options;
      for (const p of s.turnOrder) expect(new Set(opt[p]).size).toBe(4);
      const team = (a: SideId, b: SideId) => [...opt[a], ...opt[b]].filter(id => id.startsWith('sq'));
      for (const ids of [team('p1', 'p2'), team('p3', 'p4')]) { special += ids.length; expect(new Set(ids).size).toBe(ids.length); }
      processAcornReroll(s, 'p1', 0, rng);
      expect(new Set(opt.p1).size).toBe(4);
    }
    expect(special / (300 * 16)).toBeGreaterThan(0.24);
    expect(special / (300 * 16)).toBeLessThan(0.33);
  });
});

describe('① 차례 순서', () => {
  it('거꾸로 — 한 바퀴에 모두 한 번씩, 다시 고르면 원래대로', () => {
    const s = game();
    take(s, 'p1', 'sq02');
    expect(order(s, 2)).toBe('14321432');
    expect(s.turn).toBe(3);
    take(s, 'p2', 'sq02');
    expect(order(s, 1)).toBe('1234');
  });
  it('다시 정하기는 다음 바퀴부터, 같은 팀은 여전히 연달아 둔다', () => {
    const s = game();
    advanceTurn(s); // p2
    take(s, 'p1', 'sq01');
    expect(order(s, 1).slice(0, 3)).toBe('234');
    const now = s.turnOrder.map(p => (Number(p[1]) <= 2 ? 'A' : 'B')).join('');
    expect(['AABB', 'BBAA']).toContain(now);
  });
  it('팀 우선심사 — 다음 바퀴 한 번만 우리 팀이 먼저', () => {
    const s = game();
    take(s, 'p3', 'sq03');
    expect(order(s, 3)).toBe('123434121234');
  });
});

describe('②③ 휴식', () => {
  it('권리 정지 신청은 고른 팀의 쉬는 사람만, 직권 정지는 모든 적', () => {
    const s = game(3);
    s.teams.p3.rest = 1; s.teams.p5.rest = 1; s.teams.p2.rest = 1;
    expect(take(s, 'p1', 'sq04', { squad: 's3' }).rest).toEqual([{ side: 'p5', rest: 2 }]);
    take(s, 'p1', 'sq05');
    expect([s.teams.p2.rest, s.teams.p3.rest, s.teams.p4.rest, s.teams.p5.rest, acornSideOf(s, 'p1')!.ward]).toEqual([1, 2, undefined, 3, 15]);
  });
  it('무기한 권리 정지 — 적이 휴식을 시작할 때마다 +1(우리 팀은 그대로)', () => {
    const s = game();
    take(s, 'p1', 'sq07');
    down(s, 'p3'); down(s, 'p2');
    expect([s.teams.p3.rest, s.teams.p2.rest]).toEqual([2, 1]);
  });
  it('기간 연장 신청 · 권리 회복 신청 · 신속 복귀', () => {
    const s = game();
    take(s, 'p1', 'sq09'); take(s, 'p1', 'sq10');
    s.teams.p2.stats = { downs: 2, kills: 0, reaches: 0 };
    down(s, 'p2');
    expect(s.teams.p2.rest).toBe(2); // 세 번째 쓰러짐 3 − 1
    take(s, 'p1', 'sq08');
    expect([s.teams.p2.rest, s.enhance!.shield!.p2]).toEqual([1, 0]);
    s.activeTeam = 'p1'; advanceTurn(s);
    expect([s.teams.p2.rest, s.enhance!.shield!.p2]).toEqual([0, HP * 0.1]);
  });
});

describe('④ 팀 게이지', () => {
  it('공동 방어 — 한 번은 줄지 않고 휴식은 그대로', () => {
    const s = game();
    take(s, 'p1', 'sq11');
    expect(down(s, 'p2')[0]).toMatchObject({ gauge: 2, guarded: true, rest: 1 });
    expect(down(s, 'p1')[0]).toMatchObject({ gauge: 1 });
  });
  it('공동 등록 — 다음에 채우면 +2, 한 번만', () => {
    const s = game(3); s.squads!.s1!.gauge = 0; s.squads!.s1!.gaugeMax = 9;
    take(s, 'p1', 'sq12');
    expect(reach(s, 'p1')[0]).toMatchObject({ gauge: 2 });
    expect(reach(s, 'p2')[0]).toMatchObject({ gauge: 3 });
  });
  it('공동 권리 무효화 — 고른 팀의 게이지 −1, 한 칸 남은 팀은 깎지 못한다', () => {
    const s = game(3);
    s.squads!.s2!.gauge = 1;
    expect(take(s, 'p1', 'sq13', { squad: 's3' }).gauge).toEqual({ squad: 's3', gauge: 1 });
    expect(take(s, 'p1', 'sq13').gauge).toBeUndefined();
  });
});

describe('⑤⑥ 팀 전원 · 연계', () => {
  it('팀 전원 능력치는 팀원 모두에게, 적에게는 들지 않는다', () => {
    const s = game();
    take(s, 'p1', 'sq14'); take(s, 'p2', 'sq16');
    expect(['p1', 'p2', 'p3'].map(p => [acornStats(s, p).guard, acornStats(s, p).skill])).toEqual([[5, 10], [5, 10], [0, 0]]);
  });
  const heal = (s: GameState, ally: SideId) => {
    s.pendingChoice = s.activeTeam;
    return (processSkillChoice(s, 'rabbit', undefined, ally).events[0] as Extract<GameEvent, { type: 'skillApplied' }>).myHpDelta;
  };
  it('통상실시권 허락 — 다른 팀원에게 걸 때만 +20%', () => {
    const s = game(); take(s, 'p1', 'sq18');
    expect(heal(s, 'p2')).toBe(60);
    s.activeTeam = 'p1'; s.enhance!.cooldowns.p1.rabbit = 0;
    expect(heal(s, 'p1')).toBe(50);
  });
  it('연계 출원 — 팀원 바로 뒤의 첫 기술만 +15%', () => {
    const s = game(); take(s, 'p1', 'sq20'); take(s, 'p2', 'sq20');
    expect(heal(s, 'p1')).toBe(50); // 첫 차례 — 앞사람이 없다
    expect([s.activeTeam, heal(s, 'p2')]).toEqual(['p2', 57]);
  });
  it('크로스 라이선스 — 짝 경험치의 25%를 팀원도', () => {
    const s = game(); take(s, 'p1', 'sq19');
    for (const a of ['sheep', 'rabbit', 'mermaid', 'tiger'] as const) s.stacks[a] = [];
    s.stacks.tiger = [{ id: 901, animal: 'tiger', num: 10, collectedBy: null }, { id: 902, animal: 'tiger', num: 10, collectedBy: null }] as unknown as GameState['stacks']['tiger'];
    const before = s.teams.p2.exp.tiger;
    const [e] = settleStacks(s, () => 0) as Extract<GameEvent, { type: 'collect' }>[];
    expect([e.shared, s.teams.p2.exp.tiger - before, s.teams.p3.exp.tiger]).toEqual([{ p2: Math.floor(e.exp / 4) }, Math.floor(e.exp / 4), 0]);
  });
  it('침해 소송 · 권리 승계 — 쓰러뜨린 적에게 출혈, 남은 팀원 회복', () => {
    const s = game(); take(s, 'p1', 'sq21'); take(s, 'p2', 'sq22');
    down(s, 'p1', 'p3');
    expect([s.enhance!.bleed.p3.turns, s.enhance!.bleed.p3.amount, s.teams.p2.hp, s.teams.p1.hp]).toEqual([3, 22, HP + 40, HP]);
    s.activeTeam = 'p3'; s.pendingChoice = 'p3';
    processPass(s);
    expect(s.teams.p3.hp).toBe(HP - 22);
  });
});
