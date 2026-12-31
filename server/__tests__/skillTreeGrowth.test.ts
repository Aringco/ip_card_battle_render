import { ANIMALS, ENHANCE_SETTINGS, PLACES, PLAYER_COLORS, THRESHOLDS, TREE, TREE_BASIC, TREE_TOKEN_BASE, canUseSkill, cardOpen, enhanceMaxLevel, treeCard, treeStepPct } from 'shared';
import type { Animal, GameEvent, GameSettings, GameState, SideId, SquadId, TreeCardId, TreeKind } from 'shared';
import { processAcornPick, processGrowthPick, processGrowthToken, processPass, processPlayerAction, processSkillChoice, processTimeout } from '../engine/gameEngine';
import { autoPickGrowth, pickGrowth, spendToken, syncGrowth } from '../engine/growth';
import { advanceTurn, initEnhanceGame, initGame, initIndividualGame } from '../engine/turnManager';
import type { Cast } from '../engine/enhance/cast';
import { serializeState } from '../serializer';

// 스킬 트리의 흐름(docs/SKILL_TREE_CONCEPT.md §2 · §8) — 동물마다의 효과 파일과 무관하게 본다: 실용신양은 "특허랑이 경험치 +20"만 하는 것으로 바꾼다
jest.mock('../engine/enhance/sheep', () => ({
  castSheep: (c: Cast) => {
    c.state.teams[c.side].exp.tiger += 20;
    c.after.push(...syncGrowth(c.state, c.rng, { side: c.side, hone: 20, wide: true }));
    return { myHpDelta: 0, oppHpDelta: 0, extraDrawsQueued: 0, procs: [] };
  },
}));

/** 씨앗을 준 난수 — 판마다 같은 결과 */
function seeded(seed = 7) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0; // mulberry32
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SETTINGS: Partial<GameSettings> = { ...ENHANCE_SETTINGS, firstTeam: 'A', secondComp: 'off', festivalTurn: 999, drawGrowthTurns: 0 };
const duel = (over: Partial<GameSettings> = {}) => initEnhanceGame(['a'], ['b'], seeded(), { ...SETTINGS, ...over });
/** 개인전 — 차례는 p1부터. squads가 있으면 강화전 팀전 */
const solo = (n: number, over: Partial<GameSettings> = {}, squads?: SquadId[]) => initIndividualGame(
  Array.from({ length: n }, (_, i) => ({ side: `p${i + 1}`, nickname: `사람${i + 1}`, color: PLAYER_COLORS[i].id, ...(squads ? { squad: squads[i] } : {}) })),
  () => 0.999, { ...SETTINGS, ...over }, true);
const cardOf = (s: GameState, side: SideId, animal: Animal) => s.enhance!.tree[side].cards[animal];
const of = <T extends GameEvent['type']>(events: GameEvent[], type: T) => events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
/** 경험치를 이 레벨이 되도록 맞추고 처리한다 */
function levelTo(s: GameState, side: SideId, animal: Animal, level: number, rng = seeded()): GameEvent[] {
  s.teams[side].exp[animal] = (level - 1) * THRESHOLDS[animal];
  return syncGrowth(s, rng);
}
/** 지금 줄 맨 앞의 후보를 원하는 것으로 바꿔 놓는다 */
function offerOf(s: GameState, side: SideId, animal: Animal, options: TreeCardId[], kind: TreeKind, level = 2, left = 1): void {
  const c = cardOf(s, side, animal);
  c.queue = [{ kind, level, size: 3, due: 2 }];
  c.offer = { options: [...options], left, taken: 0, seen: [...options] };
}

describe('카드가 열리는 때', () => {
  it('처음에는 잠겨 있고 Lv.2가 되는 순간 열리며, 경험치가 줄어도 다시 잠기지 않는다', () => {
    const s = duel();
    expect(ANIMALS.map(a => canUseSkill(s, 'A', a))).toEqual([false, false, false, false]);
    expect(levelTo(s, 'A', 'tiger', 2)).toEqual([{ type: 'growth', team: 'A', animal: 'tiger', level: 2, kind: 'level', opened: true }]);
    expect(canUseSkill(s, 'A', 'tiger')).toBe(true);
    s.teams.A.exp.tiger = 3;
    expect([cardOpen(s, 'A', 'tiger'), syncGrowth(s, seeded())]).toEqual([true, []]);
    // 같은 레벨에 다시 올라도 또 고르지 않는다
    s.teams.A.exp.tiger = 25;
    expect([syncGrowth(s, seeded()), cardOf(s, 'A', 'tiger').queue.length, cardOf(s, 'A', 'tiger').tokens]).toEqual([[], 1, 1]);
  });
  it("방 설정이 '처음부터'면 Lv.1부터 쓰고, 열렸다는 알림도 없다", () => {
    const s = duel({ cardUnlock: 'start' });
    expect(ANIMALS.every(a => canUseSkill(s, 'A', a))).toBe(true);
    expect(of(levelTo(s, 'A', 'sheep', 2), 'growth')[0].opened).toBeUndefined();
  });
  it('이번 뽑기로 열린 카드를 그 차례에 곧바로 쓸 수 있다', () => {
    const s = duel();
    for (const a of ANIMALS) s.teams.A.exp[a] = THRESHOLDS[a];
    const { events } = processPlayerAction(s, 'forest_road', seeded());
    expect(of(events, 'growth').filter(e => e.opened).map(e => e.animal)).toEqual([...ANIMALS]);
    expect(s.pendingChoice).toBe('A');
    // 뽑기 · 정산 뒤에 놓인다
    expect(events.findIndex(e => e.type === 'growth')).toBeGreaterThan(events.map(e => e.type).lastIndexOf('draw'));
  });
  it('일반 판은 난수를 더 쓰지 않고 아무 일도 없다', () => {
    const s = initGame(['a'], ['b'], seeded());
    s.teams.A.exp.tiger = 99;
    const rng = jest.fn(() => 0.5);
    expect([syncGrowth(s, rng), pickGrowth(s, 'A', 'tiger', 'T0', rng), spendToken(s, 'A', 'tiger', 'boost', rng), autoPickGrowth(s, 'A', rng, 'all')]).toEqual([[], [], [], []]);
    expect(rng).not.toHaveBeenCalled();
  });
});

describe('언제 무엇을 고르나 (§2-3)', () => {
  const HIGH = ['level', 'level', 'rare', 'level', 'level', 'level', 'rare', 'level', 'level', 'legend', 'token'];
  const LOW = ['level', 'rare', 'level', 'rare', 'level', 'legend', 'token'];
  it.each([['sheep', HIGH], ['rabbit', HIGH], ['mermaid', LOW], ['tiger', LOW]] as const)('%s', (animal, kinds) => {
    const s = duel();
    expect(kinds.map((_, i) => of(levelTo(s, 'A', animal, i + 2), 'growth').map(e => e.kind))).toEqual(kinds.map(k => [k]));
    expect(cardOf(s, 'A', animal).tokens).toBe(kinds.length);
  });
  it('한 번에 여러 레벨이 오르면 줄이 쌓이고, 앞의 것을 고른 뒤에야 뒤의 후보가 나온다', () => {
    const s = duel();
    expect(of(levelTo(s, 'A', 'tiger', 4), 'growth').map(e => e.level)).toEqual([2, 3, 4]);
    const c = cardOf(s, 'A', 'tiger');
    expect([c.queue.map(q => q.kind), c.tokens]).toEqual([['level', 'rare', 'level'], 3]);
    expect(c.offer!.options.map(id => treeCard(id).kind)).toEqual(['level', 'level', 'level']);
    const { events } = processGrowthPick(s, 'A', 'tiger', c.offer!.options[0], seeded());
    expect(events).toEqual([expect.objectContaining({ type: 'growthPicked', team: 'A', animal: 'tiger', rank: 1 })]);
    expect([c.queue.map(q => q.level), c.offer!.options.map(id => treeCard(id).kind)]).toEqual([[3, 4], ['rare', 'rare', 'rare']]);
  });
  it('Max 뒤로는 한 칸마다 토큰만 — 한꺼번에 오르면 이벤트는 하나다', () => {
    const s = duel();
    const max = enhanceMaxLevel('tiger');
    levelTo(s, 'A', 'tiger', max);
    const c = cardOf(s, 'A', 'tiger');
    const before = { tokens: c.tokens, queue: c.queue.length };
    expect(levelTo(s, 'A', 'tiger', max + 3)).toEqual([{ type: 'growth', team: 'A', animal: 'tiger', level: max + 3, kind: 'token' }]);
    expect([c.tokens - before.tokens, c.queue.length - before.queue, c.reached]).toEqual([3, 0, max + 3]);
  });
});

describe('고르기', () => {
  it('미뤄도 기본 능력의 크기는 고를 것이 생긴 레벨의 것이다', () => {
    const s = duel();
    levelTo(s, 'A', 'tiger', 6);
    const c = cardOf(s, 'A', 'tiger');
    c.offer!.options = ['T0'];
    pickGrowth(s, 'A', 'tiger', 'T0', seeded());
    expect([c.base, c.picks.T0, c.queue[0].level]).toEqual([treeStepPct('tiger', 2), 1, 3]);
  });
  it('후보에 없는 것 · 끝난 판 · 순위가 정해진 사람은 받지 않는다', () => {
    const s = solo(3);
    offerOf(s, 'p1', 'tiger', ['T1', 'T2', 'T6'], 'level');
    expect(pickGrowth(s, 'p1', 'tiger', 'T0', seeded())).toEqual([]);
    s.teams.p1.finish = { rank: 3, reason: 'out' };
    cardOf(s, 'p1', 'tiger').tokens = 1;
    expect([pickGrowth(s, 'p1', 'tiger', 'T1', seeded()), spendToken(s, 'p1', 'tiger', 'boost', seeded())]).toEqual([[], []]);
    delete s.teams.p1.finish;
    s.phase = 'ended';
    expect([pickGrowth(s, 'p1', 'tiger', 'T1', seeded()), autoPickGrowth(s, 'p1', seeded(), 'all')]).toEqual([[], []]);
  });
  it('없으면 쓸모없는 희귀는 그 효과를 함께 준다 — 이미 있으면 주지 않는다', () => {
    const s = duel();
    offerOf(s, 'A', 'tiger', ['TR1', 'TR4', 'TR11'], 'rare', 3);
    expect(pickGrowth(s, 'A', 'tiger', 'TR1', seeded())).toEqual([{ type: 'growthPicked', team: 'A', animal: 'tiger', id: 'TR1', rank: 1, granted: 'T2' }]);
    expect(cardOf(s, 'A', 'tiger').picks).toEqual({ TR1: 1, T2: 1 });
    offerOf(s, 'A', 'tiger', ['TR2'], 'rare', 5);
    expect(of(pickGrowth(s, 'A', 'tiger', 'TR2', seeded()), 'growthPicked')[0].granted).toBeUndefined();
    expect(cardOf(s, 'A', 'tiger').picks.T2).toBe(1);
  });
  it('천재 발명가 — 모든 카드의 레벨업에서 둘을 고르고, 승격은 하나다', () => {
    const s = duel();
    cardOf(s, 'A', 'sheep').picks.SL2 = 1;
    levelTo(s, 'A', 'tiger', 3);
    const c = cardOf(s, 'A', 'tiger');
    expect(c.offer!.left).toBe(TREE.geniusPicks);
    const [first, second, third] = c.offer!.options;
    pickGrowth(s, 'A', 'tiger', first, seeded());
    expect(c.offer).toMatchObject({ options: [second, third], left: 1, taken: 1 });
    expect([pickGrowth(s, 'A', 'tiger', first, seeded()), spendToken(s, 'A', 'tiger', 'reroll', seeded())]).toEqual([[], []]);
    pickGrowth(s, 'A', 'tiger', second, seeded());
    expect([c.queue[0].kind, c.offer!.left]).toEqual(['rare', 1]);
  });
  it('도토리 카드를 고르는 중 · 상대 차례에도 고르고 토큰을 쓴다', () => {
    const s = duel({ festivalTurn: 1 });
    expect(s.enhance!.acorn!.offer).not.toBeNull();
    levelTo(s, 'B', 'rabbit', 2);
    expect(processGrowthToken(s, 'B', 'rabbit', 'boost', seeded()).events).toHaveLength(1);
    expect(processGrowthPick(s, 'B', 'rabbit', cardOf(s, 'B', 'rabbit').offer!.options[0], seeded()).events).toHaveLength(1);
  });
});

describe('토큰', () => {
  it('작은 강화 — 처음 값의 10%, 잠긴 카드에는 못 쓴다', () => {
    const s = duel();
    const c = cardOf(s, 'A', 'tiger');
    c.tokens = 1;
    expect([spendToken(s, 'A', 'tiger', 'boost', seeded()), c.tokens]).toEqual([[], 1]);
    levelTo(s, 'A', 'tiger', 2);
    expect(spendToken(s, 'A', 'tiger', 'boost', seeded())).toEqual([{ type: 'growthToken', team: 'A', animal: 'tiger', use: 'boost' }]);
    expect([c.base, c.tokens]).toEqual([TREE_TOKEN_BASE, 1]);
    c.tokens = 0;
    expect(spendToken(s, 'A', 'tiger', 'boost', seeded())).toEqual([]);
  });
  it('다시 뽑기 — 처음 보는 것을 먼저, 토큰이 없으면 못 한다', () => {
    const s = duel();
    levelTo(s, 'A', 'tiger', 2);
    const c = cardOf(s, 'A', 'tiger');
    const before = [...c.offer!.options];
    expect(spendToken(s, 'A', 'tiger', 'reroll', seeded(3))).toEqual([{ type: 'growthToken', team: 'A', animal: 'tiger', use: 'reroll' }]);
    expect(c.tokens).toBe(0);
    // 첫 레벨업에 나올 수 있는 것은 다섯(출혈량 증가는 출혈이 있어야) — 처음 보는 둘이 모두 나오고 하나만 다시 보인다
    expect(c.offer!.options.filter(o => !before.includes(o))).toHaveLength(2);
    expect(c.offer!.seen).toEqual(expect.arrayContaining([...before, ...c.offer!.options]));
    const now = [...c.offer!.options];
    expect([spendToken(s, 'A', 'tiger', 'reroll', seeded()), c.offer!.options]).toEqual([[], now]);
  });
  it('전설 셋은 모두 보였으므로 다시 뽑을 수 없다(토큰도 그대로)', () => {
    const s = duel();
    levelTo(s, 'A', 'tiger', enhanceMaxLevel('tiger'));
    const c = cardOf(s, 'A', 'tiger');
    while (c.queue[0].kind !== 'legend') pickGrowth(s, 'A', 'tiger', c.offer!.options[0], seeded());
    const tokens = c.tokens;
    expect(c.offer!.options).toHaveLength(3);
    expect([spendToken(s, 'A', 'tiger', 'reroll', seeded()), c.tokens]).toEqual([[], tokens]);
  });
});

describe('실용신양으로 오른 레벨', () => {
  it('넓은 안목은 실용신양으로 오른 레벨업만 넷 — 그 전에 이미 올라 있던 것은 셋이다', () => {
    const s = duel({ cardUnlock: 'start' });
    s.pendingChoice = 'A';
    s.teams.A.exp.mermaid = 20;
    const { events } = processSkillChoice(s, 'sheep', undefined, undefined, seeded());
    expect(cardOf(s, 'A', 'mermaid').queue[0].size).toBe(3);
    expect([cardOf(s, 'A', 'tiger').queue[0].size, cardOf(s, 'A', 'tiger').offer!.options.length]).toEqual([TREE.wideSize, TREE.wideSize]);
    // 미리 올라 있던 것 → 기술 → 기술로 오른 것
    const order = events.flatMap(e => (e.type === 'growth' ? [e.animal] : e.type === 'skillApplied' ? ['기술'] : []));
    expect(order).toEqual(['mermaid', '기술', 'tiger']);
    // 기술 강화는 레벨이 오른 카드에만
    expect(s.enhance!.tree.A.honed).toEqual({ tiger: 20 });
  });
  it('승격은 넓은 안목이 있어도 셋이다', () => {
    const s = duel();
    s.teams.A.exp.tiger = 40;
    syncGrowth(s, seeded(), { side: 'A', hone: 0, wide: true });
    expect(cardOf(s, 'A', 'tiger').queue.map(q => q.size)).toEqual([4, 3]);
    expect(s.enhance!.tree.A.honed).toEqual({});
  });
});

describe('대신 고르기', () => {
  it('내 차례에 생긴 것은 다음 내 차례가 끝날 때', () => {
    const s = duel();
    levelTo(s, 'A', 'tiger', 2);
    const picked = () => of(advanceTurn(s, seeded()), 'growthPicked');
    expect([picked(), picked()]).toEqual([[], []]); // 이번 A · B
    expect(picked()).toEqual([expect.objectContaining({ team: 'A', animal: 'tiger', auto: true })]);
    expect(cardOf(s, 'A', 'tiger').queue).toEqual([]);
  });
  it('남의 차례에 생긴 것은 다음 내 차례가 끝날 때', () => {
    const s = duel();
    levelTo(s, 'B', 'tiger', 3);
    const c = cardOf(s, 'B', 'tiger');
    expect(c.queue.map(q => q.due)).toEqual([1, 1]);
    expect(of(advanceTurn(s, seeded()), 'growthPicked')).toEqual([]);
    expect(of(advanceTurn(s, seeded()), 'growthPicked').map(e => e.team)).toEqual(['B', 'B']); // 줄에 있던 둘 다
  });
  it("'all'은 줄이 빌 때까지 — 천재 발명가의 둘째 몫까지", () => {
    const s = duel();
    cardOf(s, 'A', 'sheep').picks.SL2 = 1;
    for (const a of ANIMALS) s.teams.A.exp[a] = THRESHOLDS[a] * 20;
    syncGrowth(s, seeded());
    const events = of(autoPickGrowth(s, 'A', seeded(), 'all'), 'growthPicked');
    expect(events.filter(e => e.animal === 'tiger')).toHaveLength(3 * 2 + 3);
    expect(events.filter(e => e.animal === 'rabbit')).toHaveLength(7 * 2 + 3);
    for (const a of ANIMALS) {
      const c = cardOf(s, 'A', a);
      expect([c.queue, c.offer]).toEqual([[], null]);
      // 어느 카드도 최대 단계를 넘지 않는다
      for (const [id, n] of Object.entries(c.picks)) if (id !== TREE_BASIC[a]) expect(n).toBeLessThanOrEqual(treeCard(id as TreeCardId).max);
    }
  });
});

describe('차례가 끝날 때', () => {
  const bleeding = (over: object = {}) => {
    const s = duel();
    s.enhance!.bleed.A = { turns: 2, amount: 100, by: 'B', ...over };
    return s;
  };
  const tickOf = (events: GameEvent[]) => of(events, 'enhanceTick')[0];
  it('흡혈 — 출혈이 깎은 체력의 일부를 건 사람이 회복한다', () => {
    const s = bleeding();
    cardOf(s, 'B', 'tiger').picks.TR1 = 1;
    expect(tickOf(advanceTurn(s, seeded()))).toMatchObject({ kind: 'bleed', amount: 100, turnsLeft: 1, drain: { side: 'B', amount: TREE.drain }, hpAfter: { A: 800, B: 900 + TREE.drain } });
    expect(tickOf(advanceTurn(bleeding(), seeded())).drain).toBeUndefined();
  });
  it('흡혈로 목표 체력에 닿으면 그 자리에서 이긴다', () => {
    const s = bleeding();
    cardOf(s, 'B', 'tiger').picks.TR1 = 1;
    s.teams.B.hp = 1790;
    expect(of(advanceTurn(s, seeded()), 'gameEnd')).toEqual([{ type: 'gameEnd', winner: 'B', reason: 'knockout' }]);
  });
  it('흡혈로 다음 차례인 사람의 순위가 정해지면 그다음 사람에게 넘어간다', () => {
    const s = solo(3);
    s.enhance!.bleed.p1 = { turns: 1, amount: 100, by: 'p2' };
    cardOf(s, 'p2', 'tiger').picks.TR1 = 1;
    s.teams.p2.hp = 1790;
    advanceTurn(s, seeded());
    expect([s.ranks, s.activeTeam, s.turn]).toEqual([{ p2: 1 }, 'p3', 1]);
  });
  it('쉬는 사람은 흡혈하지 못한다', () => {
    const s = solo(4, {}, ['s1', 's1', 's2', 's2']);
    s.enhance!.bleed.p1 = { turns: 1, amount: 100, by: 'p3' };
    cardOf(s, 'p3', 'tiger').picks.TR1 = 1;
    s.teams.p3.rest = 1;
    expect(tickOf(advanceTurn(s, seeded())).drain).toBeUndefined();
  });
  it('멎지 않는 상처는 턴이 줄지 않고, 약점 확대는 출혈의 양을 키운다', () => {
    const s = bleeding({ endless: true });
    s.enhance!.worsen.A = { turns: 1, pct: TREE.worsen };
    expect(tickOf(advanceTurn(s, seeded()))).toMatchObject({ amount: 100 + TREE.worsen, turnsLeft: 2 });
    expect(s.enhance!.bleed.A).toMatchObject({ turns: 2, endless: true });
  });
  it('되갚기의 기억은 내 차례가 끝나면 사라진다', () => {
    const s = duel();
    s.enhance!.tree.A.struck = s.enhance!.tree.B.struck = true;
    advanceTurn(s, seeded());
    expect([s.enhance!.tree.A.struck, s.enhance!.tree.B.struck]).toEqual([false, true]);
  });
  it('씨앗 — 가진 사람이 실용신양을 쓰지 않고 마친 차례만 세고 상한에서 멈춘다', () => {
    const s = duel();
    const { A, B } = s.enhance!.tree;
    A.cards.sheep.picks.SR9 = 1;
    for (let i = 0; i < 10; i++) advanceTurn(s, seeded());
    expect([A.seed, B.seed]).toEqual([TREE.seedMax, 0]);
    A.seed = 0;
    s.enhance!.usedThisTurn = ['rabbit', 'sheep'];
    advanceTurn(s, seeded());
    expect(A.seed).toBe(0);
  });
});

describe('차례가 시작될 때', () => {
  const shelter = (o: object) => ({ guard: 0, cap: 0, absorb: 0, taken: 0, spring: 0, ...o });
  it('생명의 샘 → 피해 흡수 순으로 회복하고 보호가 끝난다', () => {
    const s = duel();
    s.enhance!.shelter.B = shelter({ guard: 8, absorb: 25, taken: 200, spring: 35 });
    s.enhance!.evade!.B = 20;
    const ticks = of(advanceTurn(s, seeded()), 'enhanceTick');
    expect(ticks.map(t => [t.kind, t.amount, t.turnsLeft, t.hpAfter.B])).toEqual([['spring', 35, 0, 935], ['absorb', 50, 0, 985]]);
    expect([s.enhance!.shelter.B, s.enhance!.evade!.B]).toEqual([shelter({}), 0]);
  });
  it('오를 것이 없으면 알리지 않는다', () => {
    const s = duel({ winMode: 'annihilate' });
    s.enhance!.shelter.B = shelter({ spring: 35 });
    expect(of(advanceTurn(s, seeded()), 'enhanceTick')).toEqual([]);
  });
  it('그 회복으로 1위가 되면(3명) 다음 사람에게 넘어가고, 지속 효과는 아무에게도 들지 않는다', () => {
    const s = solo(3);
    s.teams.p2.hp = 1780;
    s.enhance!.shelter.p2 = shelter({ spring: 35 });
    s.enhance!.bleed.p2 = { turns: 2, amount: 100, by: 'p1' };
    s.enhance!.bleed.p3 = { turns: 2, amount: 100, by: 'p1' };
    const events = advanceTurn(s, seeded());
    expect([s.ranks, s.activeTeam, s.phase, s.turn]).toEqual([{ p2: 1 }, 'p3', 'playing', 1]);
    expect([s.teams.p2.hp, s.teams.p3.hp, of(events, 'enhanceTick').length]).toEqual([1815, 900, 1]);
  });
  it('턴이 오르며 열린 도토리 고르기에서도 순위가 정해진 사람은 빠진다', () => {
    const s = solo(3, { festivalTurn: 2 });
    advanceTurn(s, seeded());
    advanceTurn(s, seeded()); // p3 차례
    s.teams.p1.hp = 1780;
    s.enhance!.shelter.p1 = shelter({ spring: 35 });
    advanceTurn(s, seeded());
    expect([s.activeTeam, s.turn, Object.keys(s.enhance!.acorn!.offer!.picked)]).toEqual(['p2', 2, ['p2', 'p3']]);
  });
  it('팀전은 자기 차례에 채워도 그 차례를 두고 나서 쉰다', () => {
    const s = solo(4, {}, ['s1', 's1', 's2', 's2']);
    Object.assign(s.squads!.s1!, { gauge: 2, gaugeMax: 6 });
    s.teams.p2.hp = 1190;
    s.settings.targetScore = 600;
    s.enhance!.shelter.p2 = shelter({ spring: 35 });
    expect(of(advanceTurn(s, seeded()), 'squadGauge')).toEqual([expect.objectContaining({ side: 'p2', reason: 'reach', gauge: 3, rest: 1 })]);
    expect([s.activeTeam, s.teams.p2.rest]).toEqual(['p2', 1]);
  });
});

describe('진입점마다 레벨을 본다', () => {
  it('패스 · 시간초과 · 도토리 고르기', () => {
    const pass = duel();
    pass.pendingChoice = 'A';
    pass.teams.B.exp.tiger = 20;
    expect(of(processPass(pass, false, seeded()).events, 'growth')).toHaveLength(1);
    // 상대의 차례가 막 시작된 뒤에 보므로 그 사람에게는 '내 차례에 생긴 것'이다
    expect(cardOf(pass, 'B', 'tiger').queue[0].due).toBe(2);

    const late = duel({ festivalTurn: 1 });
    late.teams.A.exp.tiger = 20;
    expect(of(processTimeout(late, seeded()).events, 'growth').some(e => e.team === 'A' && e.animal === 'tiger')).toBe(true);

    const acorn = duel({ festivalTurn: 1 });
    acorn.teams.A.exp.tiger = 20;
    expect(processAcornPick(acorn, 'A', '없는 카드', seeded()).events).toEqual([]);
    const id = acorn.enhance!.acorn!.offer!.options.A[0];
    const { events } = processAcornPick(acorn, 'A', id, seeded());
    expect([events[0].type, of(events, 'growth').length > 0]).toEqual(['acornPicked', true]);
  });
  it('봇끼리 — 패스와 뽑기만으로 100차례를 두어도 줄이 끝없이 쌓이지 않는다', () => {
    const s = duel({ drawGrowthTurns: 1 });
    const rng = seeded(11);
    for (let i = 0; i < 100; i++) {
      processPlayerAction(s, PLACES.filter(p => p !== s.lastPlace)[Math.floor(rng() * 3)], rng);
      processPass(s, false, rng);
      for (const side of ['A', 'B']) for (const a of ANIMALS) for (const q of cardOf(s, side, a).queue) expect(q.due).toBeGreaterThan(0);
    }
    expect(cardOf(s, 'A', 'tiger').reached).toBeGreaterThan(enhanceMaxLevel('tiger'));
  });
});

it('재접속 — 직렬화해도 줄 · 후보 · 토큰이 그대로이고, 뒤의 고르기가 따라 들어가지 않는다', () => {
  const s = duel();
  levelTo(s, 'A', 'tiger', 4);
  const sent = serializeState(s, 0, 0, { A: 'a', B: 'b' }, { A: ['m1'], B: ['m2'] });
  expect(JSON.parse(JSON.stringify(sent.enhance!.tree))).toEqual(JSON.parse(JSON.stringify(s.enhance!.tree)));
  pickGrowth(s, 'A', 'tiger', cardOf(s, 'A', 'tiger').offer!.options[0], seeded());
  expect(sent.enhance!.tree.A.cards.tiger.queue).toHaveLength(3);
});
