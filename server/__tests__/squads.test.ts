import { ENHANCE_SETTINGS, PLAYER_COLORS, alliesOf, enemiesOf, opponentsOf, targetSpec } from 'shared';
import type { GameEvent, GameSettings, GameState, SideId, SquadId } from 'shared';
import { heuristicDecision } from '../ai/searchBot';
import { processAcornPick, processForfeit, processPass, processPlayerAction, processSkillChoice } from '../engine/gameEngine';
import { advanceTurn, initIndividualGame } from '../engine/turnManager';

// 강화전 팀전 — docs/TEAM_ENHANCE_ROADMAP.md §2 ~ §4 · §6
const HP = 400; // 시작 체력 = targetScore, 목표 체력 = 800
/** sizes [2, 2] = p1 · p2가 팀 1, p3 · p4가 팀 2. 차례는 언제나 p1부터 앉은 순서(rng가 섞지 않는다) */
function game(sizes: number[], settings: Partial<GameSettings> = {}): GameState {
  let n = 0;
  const players = sizes.flatMap((size, t) => Array.from({ length: size }, () => ({
    side: `p${++n}`, nickname: `사람${n}`, color: PLAYER_COLORS[n - 1].id, squad: `s${t + 1}` as SquadId,
  })));
  const state = initIndividualGame(players, () => 0.999, { ...ENHANCE_SETTINGS, targetScore: HP, festivalTurn: 999, secondComp: 'off', cardUnlock: 'start', ...settings }, true);
  // 게이지 규칙을 보는 시험은 넉넉한 게이지(한 사람 2칸의 절반)로 — 기본값(한 사람 1칸)이면 두 명 팀은 한 번 쓰러져도 끝난다
  if (!settings.winMode) for (const sq of Object.values(state.squads!)) Object.assign(sq!, { gauge: sq!.sides.length, gaugeMax: sq!.sides.length * 2 });
  return state;
}
/** 지금 차례를 side의 행동 선택으로 */
function turnOf(state: GameState, side: SideId): void {
  state.activeTeam = side;
  state.pendingChoice = side;
}
const of = <T extends GameEvent['type']>(events: GameEvent[], type: T) => events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

describe('시작', () => {
  it.each([['normal', 1, 2], ['annihilate', 2, 2], ['recovery', 0, 2]] as const)('%s — 두 명 팀의 게이지는 %d / %d칸', (winMode, gauge, gaugeMax) => {
    expect(game([2, 2], { winMode }).squads!.s1).toMatchObject({ sides: ['p1', 'p2'], gauge, gaugeMax });
  });
  it('팀 순서는 같은 팀이 연달아, 개인 순서는 모두 섞는다', () => {
    const make = (squadOrder: GameSettings['squadOrder']) => {
      const seq = [0.1, 0.7, 0.3, 0.9, 0.5, 0.2, 0.8, 0.4]; let i = 0;
      return initIndividualGame(game([4, 4]).squads!.s1!.sides.concat(game([4, 4]).squads!.s2!.sides).map((side, k) => ({ side, nickname: side, color: PLAYER_COLORS[k].id, squad: (k < 4 ? 's1' : 's2') as SquadId })),
        () => seq[i++ % seq.length], { ...ENHANCE_SETTINGS, squadOrder }, true);
    };
    const changes = (s: GameState) => s.turnOrder.filter((side, i) => i > 0 && s.squads!.s1!.sides.includes(side) !== s.squads!.s1!.sides.includes(s.turnOrder[i - 1])).length;
    expect(changes(make('team'))).toBe(1);
    expect(changes(make('individual'))).toBeGreaterThan(1);
  });
  it('팀 순서의 후공 보상은 팀의 자리로 — 뒤 팀 모두가 같은 만큼 더 받는다', () => {
    const s = game([2, 2], { secondComp: 'strong' });
    expect(['p1', 'p2', 'p3', 'p4'].map(p => s.teams[p].exp.tiger)).toEqual([0, 0, 4, 4]);
  });
});

describe('아군 · 적', () => {
  it('쉬는 사람은 대상에서 빠지지만 적이기는 하다', () => {
    const s = game([2, 2]);
    s.teams.p2.rest = 1; s.teams.p3.rest = 1;
    expect([alliesOf(s, 'p1'), opponentsOf(s, 'p1'), enemiesOf(s, 'p1')]).toEqual([['p1'], ['p4'], ['p3', 'p4']]);
  });
  it('실용신양 · 상표토끼 · 디자인어는 아군, 특허랑이 · 상대에게 거는 디자인어(약화 …)는 상대를 고른다', () => {
    const s = game([2, 2]);
    const spec = (animal: 'sheep' | 'rabbit' | 'mermaid' | 'tiger') => {
      const t = targetSpec(s, animal, 'p1');
      return `${t.ally ? '아군' : ''}${t.enemy ? '상대' : ''}`;
    };
    expect([spec('sheep'), spec('rabbit'), spec('mermaid'), spec('tiger')]).toEqual(['아군', '아군', '아군', '상대']);
    s.enhance!.tree.p1.cards.mermaid.picks.M1 = 1;
    expect(spec('mermaid')).toBe('아군상대');
  });
  it('아군에게 건 효과는 그 사람에게 들고, 증폭 · 능력은 쓴 사람의 것을 쓴다', () => {
    const s = game([2, 2]);
    s.teams.p1.pendingMultiplier = 2;
    Object.assign(s.enhance!.tree.p1.cards.rabbit.picks, { R1: 1, R3: 1 });
    turnOf(s, 'p1');
    const [e] = of(processSkillChoice(s, 'rabbit', undefined, 'p2').events, 'skillApplied');
    expect(e).toMatchObject({ team: 'p1', ally: 'p2', multiplierUsed: 2, myHpDelta: 100 });
    expect([s.teams.p1.hp, s.teams.p2.hp, s.teams.p1.pendingMultiplier]).toEqual([HP, HP + 100, 1]);
    expect([s.enhance!.shield?.p2, s.enhance!.regen.p2.turns, s.enhance!.regen.p1.turns]).toEqual([30, 2, 0]);

    turnOf(s, 'p1');
    processSkillChoice(s, 'sheep', undefined, 'p2');
    turnOf(s, 'p1');
    expect(of(processSkillChoice(s, 'mermaid', undefined, 'p2').events, 'skillApplied')[0].multiplierAfter).toBe(1.4);
    expect([s.teams.p2.pendingExtraDraws, s.teams.p1.pendingExtraDraws, s.teams.p2.pendingMultiplier, s.teams.p1.pendingMultiplier]).toEqual([3, 0, 1.4, 1]);
  });
  it.each([['아군을 노린 특허랑이', 'tiger', 'p2', undefined], ['적에게 건 회복', 'rabbit', undefined, 'p3'], ['쉬는 적', 'tiger', 'p4', undefined], ['대상 없는 특허랑이', 'tiger', undefined, undefined]] as const)(
    '%s은 받지 않는다', (_n, animal, target, ally) => {
      const s = game([2, 2]);
      s.teams.p4.rest = 1;
      turnOf(s, 'p1');
      expect(processSkillChoice(s, animal, target, ally).events).toEqual([]);
    });
  it('적이 모두 쉬면 특허랑이는 못 쓰고, 약화를 고른 디자인어는 아군 몫만 든다', () => {
    const s = game([2, 2]);
    s.teams.p3.rest = 1; s.teams.p4.rest = 1; s.enhance!.tree.p1.cards.mermaid.picks.M1 = 1;
    turnOf(s, 'p1');
    expect(processSkillChoice(s, 'tiger', 'p3').events).toEqual([]);
    expect(processSkillChoice(s, 'mermaid', undefined, 'p2').events[0]).toMatchObject({ type: 'skillApplied', ally: 'p2' });
  });
});

describe('게이지 · 휴식', () => {
  it('쓰러지면 게이지 −1, 체력과 지속 효과는 되돌리고 경험치 · 배율은 남는다. 쓰러질 때마다 더 오래 쉰다', () => {
    const s = game([2, 2]);
    Object.assign(s.teams.p3, { hp: 1, pendingMultiplier: 3 }); s.teams.p3.exp.sheep = 7;
    s.enhance!.regen.p3 = { turns: 3, amount: 9 }; s.enhance!.shield = { p3: 0 };
    turnOf(s, 'p1');
    const events = processSkillChoice(s, 'tiger', 'p3').events;
    expect(of(events, 'squadGauge')[0]).toMatchObject({ squad: 's2', side: 'p3', reason: 'down', gauge: 1, rest: 1, by: 'p1' });
    expect(s.teams.p3).toMatchObject({ hp: HP, pendingMultiplier: 3, rest: 1, restKind: 'down', stats: { downs: 1 } });
    expect([s.teams.p3.exp.sheep, s.enhance!.regen.p3.turns, s.enhance!.bleed.p3.turns, s.teams.p1.stats!.kills]).toEqual([7, 0, 0, 1]);
    s.teams.p3.rest = 0; s.teams.p3.hp = 1; s.enhance!.cooldowns.p1.tiger = 0; s.squads!.s2!.gauge = 2;
    turnOf(s, 'p1');
    expect(of(processSkillChoice(s, 'tiger', 'p3').events, 'squadGauge')[0].rest).toBe(2);
  });
  it('쉬는 사람의 차례는 건너뛰며 하나씩 준다', () => {
    const s = game([2, 2]);
    s.teams.p2.rest = 2;
    s.activeTeam = 'p1';
    expect(of(advanceTurn(s), 'restSkipped')).toEqual([{ type: 'restSkipped', side: 'p2', rest: 1 }]);
    expect(s.activeTeam).toBe('p3');
  });
  it('모두 쉬면 여러 바퀴가 지나고 판은 이어진다', () => {
    const s = game([2, 2]);
    for (const p of ['p1', 'p2', 'p3', 'p4']) s.teams[p].rest = p === 'p3' ? 1 : 2;
    s.activeTeam = 'p4';
    advanceTurn(s);
    expect([s.activeTeam, s.turn]).toEqual(['p3', 3]);
  });
  it('목표 체력을 채우면 게이지 +1, 쉬던 팀원의 휴식이 준다(적의 휴식은 그대로)', () => {
    const s = game([2, 2]);
    s.teams.p1.hp = HP * 2 - 1; s.teams.p2.rest = 2; s.teams.p3.rest = 2;
    turnOf(s, 'p1');
    const events = processSkillChoice(s, 'rabbit').events;
    expect(of(events, 'squadGauge')[0]).toMatchObject({ squad: 's1', side: 'p1', reason: 'reach', gauge: 3, rest: 1 });
    expect(of(events, 'restReduced')).toEqual([{ type: 'restReduced', by: 'p1', changes: [{ side: 'p2', rest: 1 }] }]);
    expect([s.teams.p1.hp, s.teams.p3.rest! >= 1]).toEqual([HP, true]);
  });
  it('기술을 두 장 쓰는 차례에 첫 장으로 채워도 남은 기술까지 쓰고 그다음부터 쉰다', () => {
    const s = game([2, 2]);
    s.skillsPerTurn = 2; s.teams.p1.hp = HP * 2 - 1;
    turnOf(s, 'p1');
    processSkillChoice(s, 'rabbit');
    expect([s.pendingChoice, alliesOf(s, 'p1')]).toEqual(['p1', ['p1', 'p2']]);
    processSkillChoice(s, 'sheep', undefined, 'p1');
    expect([s.activeTeam, alliesOf(s, 'p2')]).toEqual(['p2', ['p2']]);
  });
  it('출혈로 쓰러지면 건 사람이 쓰러뜨린 것이다', () => {
    const s = game([2, 2]);
    s.enhance!.tree.p1.cards.tiger.picks.T2 = 1;
    turnOf(s, 'p1');
    processSkillChoice(s, 'tiger', 'p3');
    s.teams.p3.hp = 1; s.activeTeam = 'p3'; s.pendingChoice = 'p3';
    expect(of(processPass(s).events, 'squadGauge')[0]).toMatchObject({ side: 'p3', reason: 'down', by: 'p1' });
  });
});

describe('순위', () => {
  it('게이지가 가득 차면 그 팀이 1위로 빠지고 남은 팀은 계속 둔다', () => {
    const s = game([2, 2, 2]);
    s.squads!.s1!.gauge = 3; s.teams.p1.hp = HP * 2 - 1;
    turnOf(s, 'p1');
    expect(of(processSkillChoice(s, 'rabbit').events, 'squadFinished')).toEqual([{ type: 'squadFinished', squad: 's1', rank: 1, reason: 'full' }]);
    expect([s.phase, s.teams.p2.finish, s.activeTeam]).toEqual(['playing', { rank: 1, reason: 'win' }, 'p3']);
  });
  it('게이지가 0이면 팀 전원이 꼴찌로 빠지고, 한 팀만 남으면 판이 끝난다', () => {
    const s = game([2, 2]);
    s.squads!.s2!.gauge = 1; s.teams.p3.hp = 1;
    turnOf(s, 'p1');
    const events = processSkillChoice(s, 'tiger', 'p3').events;
    expect(of(events, 'squadFinished').map(e => [e.squad, e.rank, e.reason])).toEqual([['s2', 2, 'wiped'], ['s1', 1, 'last']]);
    expect([s.phase, of(events, 'gameEnd').length]).toEqual(['ended', 1]);
  });
  it('한 판정에서 함께 빠진 팀은 같은 등수다', () => {
    const s = game([1, 1, 1, 1]);
    s.teams.p2.hp = 0; s.teams.p3.hp = 1;
    turnOf(s, 'p1');
    expect(of(processSkillChoice(s, 'tiger', 'p3').events, 'squadFinished').map(e => [e.squad, e.rank])).toEqual([['s2', 3], ['s3', 3]]);
  });
  it('한 명짜리 팀끼리(1:1) — 한 번 쓰러지면 끝난다', () => {
    const s = game([1, 1]);
    s.teams.p2.hp = 1;
    turnOf(s, 'p1');
    processSkillChoice(s, 'tiger', 'p2');
    expect([s.squads!.s1!.gaugeMax, s.phase, s.squads!.s1!.finish!.rank, s.squads!.s2!.finish!.rank]).toEqual([2, 'ended', 1, 2]);
  });
  it('항복하면 팀 전원이 지고, 그 팀의 차례였으면 넘어간다', () => {
    const s = game([2, 2, 2]);
    s.activeTeam = 'p2';
    expect(of(processForfeit(s, 'p1').events, 'squadFinished')).toEqual([{ type: 'squadFinished', squad: 's1', rank: 3, reason: 'forfeit' }]);
    expect([s.teams.p2.finish!.reason, s.activeTeam]).toEqual(['forfeit', 'p3']);
  });
});

// 봇끼리 끝까지 — 어떤 구성 · 승리 방식에서도 멈추지 않고 끝난다
describe.each([[[1, 1]], [[1, 1, 1]], [[2, 2]], [[3, 3]], [[2, 2, 2, 2]], [[4, 4]]])('봇 대전 %j', sizes => {
  it.each(['normal', 'annihilate', 'recovery'] as const)('%s', winMode => {
    let seed = 7;
    const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const s = game(sizes, { winMode, festivalTurn: 3, squadOrder: sizes.length > 2 ? 'individual' : 'team' });
    let steps = 0;
    while (s.phase === 'playing' && steps++ < 20_000) {
      const offer = s.enhance!.acorn?.offer;
      const side = offer ? Object.keys(offer.picked).find(p => offer.picked[p] === null)! : s.pendingChoice ?? s.activeTeam;
      const d = heuristicDecision(s, side, rng, 'normal')!;
      if (d.kind === 'acorn') processAcornPick(s, side, d.id, rng);
      else if (d.kind === 'place') processPlayerAction(s, d.place, rng);
      else if (d.kind === 'skill' ? processSkillChoice(s, d.animal, d.target).events.length === 0 : true) processPass(s);
    }
    expect(s.phase).toBe('ended');
    expect(Object.values(s.squads!).map(q => q.finish!.rank).sort()[0]).toBe(1);
    expect(Object.keys(s.ranks)).toHaveLength(s.turnOrder.length);
  });
});
