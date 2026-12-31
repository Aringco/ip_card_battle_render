import type { Animal, ClientGameState, GameState, ServerMessage } from 'shared';
import {
  ANIMALS,
  ENHANCE_PLACE_DRAWS,
  ENHANCE_SETTINGS,
  ENHANCE_USE_EXP,
  ENHANCE_TARGET_SCORE_MAX,
  SHEEP_SAFETY_CAP,
  SETTINGS_LIMITS,
  clampEnhanceSettings,
  clampSettings,
  PLAYER_COLORS,
  enhancePlaceDrawCount,
  enhanceSkillsPerTurn,
  THRESHOLDS,
  enhanceCooldownOf,
  enhanceCooldownShown,
  enhanceLevelLabel,
  enhanceMaxLevel,
  TREE_BASE,
  enhanceCardTier,
  enhanceLevel,
  expProgressFor,
  maxTurnOf,
  rollDrawStep,
  enhancePlaceDrawRange,
  drawPlanMs,
  DRAW_TIMING,
  drawPace,
  planDraws,
  splitEnhanceCount,
  enhanceDenomTier,
  DEFAULT_SETTINGS,
} from 'shared';
import { settleStacks } from '../engine/drawCard';
import { checkKnockout, initEnhanceGame, initGame, initIndividualGame } from '../engine/turnManager';
import { processPass, processPlayerAction, processSkillChoice, processTimeout } from '../engine/gameEngine';
import { applySkillChoice, eligibleAnimals, levelOf } from '../engine/skills';
import { addShield } from '../engine/acorn';
import { Room } from '../room';
import { settleGraceMs } from '../settleTiming';

/**
 * 혼자 놀기 '카드 강화'(shared/enhance.ts · ENHANCE_MODE.md) — 엔진 규칙과 방의 시작·컴퓨터.
 * 혼자 놀기와 같은 팀전 1:1(A = 나, B = 컴퓨터) 위에 얹은 판이다.
 * 엔진 테스트는 결정론적 RNG(rng0 = 언제나 0번째 선택)로 상태를 직접 만진다(effects.test.ts와 같은 방식).
 */

const rng0 = () => 0;

/**
 * 시작 체력 500 · 승리 1000(기본 규칙은 900 · 1800). 네 카드를 처음부터 열어 둔다 — 잠금은 skillTreeGrowth.test.ts가 잰다.
 * 스킬 트리의 능력을 하나도 고르지 않은 판이다: 특허랑이 60 · 상표토끼 50 · 디자인어 +40% · 실용신양 3장 · 경험치 5(카드마다의 능력은 skillTree*.test.ts).
 */
function newGame(overrides: Partial<typeof ENHANCE_SETTINGS> = {}): GameState {
  // 도토리 축제(카드 고르기 — acorn.test.ts가 따로 잰다)는 끈다: 고르는 동안 판이 멈춰 턴을 넘기는 아래 반복이 서 버린다
  // 후공 보상도 끈다 — 경험치를 정확한 숫자로 재는 테스트가 많다(보상 자체는 맨 아래 "후공 보상" 절)
  return initEnhanceGame(['나'], ['CPU'], rng0, { ...ENHANCE_SETTINGS, targetScore: 500, festivalTurn: 999, secondComp: 'off', cardUnlock: 'start', ...overrides });
}

/**
 * 지금 차례인 편을 곧장 기술 단계로 — 장소를 누르지 않는다. 기술 하나의 효과만 재려면 뽑기(짝 · 싹쓸이의 경험치)를 거치지 않는 편이
 * 깔끔하다(뽑기 · 짝은 아래 '강화 판 짝' 묶음이 따로 잰다).
 */
function toChoice(state: GameState): void {
  state.pendingChoice = state.activeTeam;
}

/** 컴퓨터(B) 차례를 그냥 넘기고 다시 내(A) 기술 단계로. */
function cycle(state: GameState): void {
  toChoice(state);
  processPass(state);
  toChoice(state);
}

/** 이 동물의 레벨을 정확히 level로 맞춘다(임계값 × (레벨 − 1)). */
function setLevel(state: GameState, side: string, animal: Animal, level: number): void {
  state.teams[side].exp[animal] = THRESHOLDS[animal] * (level - 1);
}

describe('강화 규칙 표', () => {
  it('레벨업 경험치는 일반 판 그대로 10 · 20마다 한 단계 — 실용신양·상표토끼는 Lv.11, 디자인어·특허랑이는 Lv.7이 Max다', () => {
    expect([0, 9, 10, 99, 100, 9999].map(e => enhanceLevel('sheep', e))).toEqual([1, 1, 2, 10, 11, 11]);
    expect(enhanceLevel('rabbit', 40)).toBe(5);
    expect([0, 19, 20, 119, 120, 9999].map(e => enhanceLevel('tiger', e))).toEqual([1, 1, 2, 6, 7, 7]);
    expect(ANIMALS.map(a => enhanceMaxLevel(a))).toEqual([11, 11, 7, 7]);
    expect([enhanceLevelLabel('tiger', 6), enhanceLevelLabel('tiger', 7), enhanceLevelLabel('sheep', 7), enhanceLevelLabel('sheep', 11)]).toEqual(['6', 'Max', '7', 'Max']);
    expect(expProgressFor(true, 'sheep', 13)).toEqual({ level: 2, inLevel: 3, need: 10, over: 0 });
    // Max 뒤에도 막대는 계속 찬다 — 한 칸마다 토큰 하나(over = Max 뒤로 채운 칸)
    expect(expProgressFor(true, 'tiger', 120)).toEqual({ level: 7, inLevel: 0, need: 20, over: 0 });
    expect(expProgressFor(true, 'tiger', 165)).toEqual({ level: 7, inLevel: 5, need: 20, over: 2 });
  });

  it('쿨타임 — 등급이 오를 때만 는다(세질수록 자주 못 쓴다). 섬멸전의 특허랑이는 언제나 1', () => {
    const at = (animal: Animal, winMode: 'normal' | 'annihilate' = 'normal') => {
      const s = newGame({ winMode });
      return Array.from({ length: enhanceMaxLevel(animal) }, (_, i) => {
        setLevel(s, 'A', animal, i + 1);
        return enhanceCooldownOf(s, 'A', animal);
      });
    };
    expect(at('sheep')).toEqual([0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2]);
    expect(at('rabbit')).toEqual([0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2]);
    expect(at('mermaid')).toEqual([1, 1, 2, 2, 2, 2, 3]);
    expect(at('tiger')).toEqual([1, 1, 1, 1, 2, 2, 3]);
    expect(at('tiger', 'annihilate')).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });

});

describe('카드 등급 — 브론즈 · 실버 · 골드 · 무지개', () => {
  it('승격하는 레벨은 동물마다 다르다 — 양·토끼 4 / 8 / 11, 인어·호랑이 3 / 5 / 7', () => {
    const tiers = (animal: Animal) => Array.from({ length: enhanceMaxLevel(animal) }, (_, i) => enhanceCardTier(animal, i + 1)[0]).join('');
    for (const a of ['sheep', 'rabbit'] as const) expect(tiers(a)).toBe('bbbssssgggr');
    for (const a of ['mermaid', 'tiger'] as const) expect(tiers(a)).toBe('bbssggr');
  });

});

describe('강화 판 시작', () => {
  it('혼자 놀기와 같은 팀전 1:1 — 모든 카드가 Lv.1로 열려 있고, 시작 공유 카드도 숫자 1이며, 쿨타임은 0이다', () => {
    const s = newGame();
    expect(s.mode).toBe('team');
    expect(Object.keys(s.teams)).toEqual(['A', 'B']);
    for (const side of ['A', 'B']) {
      for (const a of ANIMALS) expect(levelOf(s, side, a)).toBe(1);
      expect(eligibleAnimals(s, side)).toEqual([...ANIMALS]);
    }
    const cards = ANIMALS.flatMap(a => s.stacks[a]);
    expect(cards.length).toBe(2);
    expect(cards.every(c => c.num === 1)).toBe(true);
    expect(s.enhance?.cooldowns.A).toEqual({ sheep: 0, rabbit: 0, mermaid: 0, tiger: 0 });
    expect(s.teams.A.hp).toBe(500);
  });

  it('선은 firstTeam으로 — A는 사람, B는 컴퓨터', () => {
    expect(newGame({ firstTeam: 'A' }).activeTeam).toBe('A');
    expect(newGame({ firstTeam: 'B' }).activeTeam).toBe('B');
  });

  it('장소를 누르면 여러 장 — 동물 2종 장소(오두막·부둣가) 1~3장, 3종 장소(숲길·강가) 4~6장(3장 단위 단계)', () => {
    expect(ENHANCE_PLACE_DRAWS).toEqual({ 2: [1, 3], 3: [4, 6] });
    const lo = () => 0;
    const hi = () => 0.9999;
    expect([enhancePlaceDrawCount('house', lo), enhancePlaceDrawCount('house', hi)]).toEqual([1, 3]);
    expect([enhancePlaceDrawCount('dock', lo), enhancePlaceDrawCount('dock', hi)]).toEqual([1, 3]);
    expect([enhancePlaceDrawCount('forest_road', lo), enhancePlaceDrawCount('forest_road', hi)]).toEqual([4, 6]);
    expect([enhancePlaceDrawCount('river_road', lo), enhancePlaceDrawCount('river_road', hi)]).toEqual([4, 6]);

    const s = newGame();
    for (const a of ANIMALS) s.stacks[a] = [];
    const { events } = processPlayerAction(s, 'forest_road', lo);
    // 4장 = 1 네 장(×5 아래)
    expect(events[0]).toMatchObject({ type: 'placeDraws', place: 'forest_road', count: 4, total: 4 });
    expect(events.filter(e => e.type === 'draw').length).toBe(4);
  });

  it('도토리 축제(2026-11-06 — 도토리 카드 고르기)는 장소의 장수를 바꾸지 않는다 — 늘 오두막 1~3장 · 숲길 4~6장', () => {
    expect(enhancePlaceDrawRange('house')).toEqual([1, 3]);
    expect(enhancePlaceDrawRange('forest_road')).toEqual([4, 6]);
    const s = newGame({ festivalTurn: 1 });
    expect(s.enhance!.acorn!.offer).not.toBeNull(); // 1턴 축제 — 고르기부터
    s.enhance!.acorn!.offer = null;
    const { events } = processPlayerAction(s, 'house', () => 0);
    expect(events.find(e => e.type === 'placeDraws')).toMatchObject({ place: 'house', total: 1 });
    expect(events.some(e => e.type === 'festivalDraws')).toBe(false);
  });

  it('나온 장수는 동물마다 배수 카드(×1000 · ×100 · ×10 · ×5 · 1)로 묶이고, 짝은 카드가 뜻하는 장수의 합으로 센다', () => {
    expect(splitEnhanceCount(128)).toEqual([1, 1, 1, 5, 10, 10, 100]);
    expect(splitEnhanceCount(2345)).toEqual([5, 10, 10, 10, 10, 100, 100, 100, 2000]);
    expect(splitEnhanceCount(53210)).toEqual([10, 100, 100, 3000, 50000]);
    expect([999, 1000, 9999, 10000, 50000].map(enhanceDenomTier)).toEqual([999, 1000, 1000, 10000, 10000]);
    expect(splitEnhanceCount(0)).toEqual([]);

    // 숲길에서 예약 201장 + 장소 4장 = 205장(홀수), rng0이면 모두 0번째 동물
    const s = newGame();
    for (const a of ANIMALS) s.stacks[a] = [];
    s.stacks.tiger.push({ id: 90003, animal: 'tiger', num: 1, collectedBy: null }); // 싹쓸이 방지
    s.teams.A.pendingExtraDraws = 201;
    const { events } = processPlayerAction(s, 'forest_road', rng0);
    const draws = events.filter(e => e.type === 'draw').map(e => (e.type === 'draw' ? e.card.num : 0));
    expect(draws).toEqual([1, 100, 100, 1, 1, 1, 1]);
    // 205(홀수)는 정산되지 않는다
    const animal = (events.find(e => e.type === 'draw') as Extract<typeof events[number], { type: 'draw' }>).card.animal;
    expect(s.stacks[animal].filter(c => c.collectedBy === null).reduce((n, c) => n + c.num, 0)).toBe(205);
    expect(events.some(e => e.type === 'collect')).toBe(false);
    // 한 장 더(합 짝수)면 장수의 합만큼 경험치가 오른다
    s.stacks[animal].push({ id: 90004, animal, num: 1, collectedBy: null });
    const settled = settleStacks(s, rng0);
    expect(settled).toEqual([expect.objectContaining({ type: 'collect', animal, exp: 412 })]); // 승격 전이라 2배
  });
});

describe('강화 판 짝', () => {
  it('승격 전(Lv.1~3)만 짝 경험치가 2배 — 승격(Lv.4)부터는 그대로', () => {
    for (const [exp, gained] of [[29, 8], [30, 4]] as const) { // 상표토끼 임계값 10: 29 = Lv.3 · 30 = Lv.4
      const s = newGame();
      for (const a of ANIMALS) s.stacks[a] = [];
      s.teams[s.activeTeam].exp.rabbit = exp;
      for (let id = 0; id < 4; id++) s.stacks.rabbit.push({ id: 90010 + id, animal: 'rabbit', num: 1, collectedBy: null });
      expect(settleStacks(s, rng0)).toEqual([expect.objectContaining({ type: 'collect', animal: 'rabbit', exp: gained })]);
    }
  });

  it('뽑는 카드는 모두 1이고, 짝이 맞으면 모인 장수만큼 경험치만 오른다 — 그 카드의 기술은 발동하지 않는다(2026-10-31 짝 효과 해제)', () => {
    const s = newGame();
    for (const a of ANIMALS) s.stacks[a] = [];
    s.stacks.tiger.push({ id: 90002, animal: 'tiger', num: 1, collectedBy: null }); // 필드를 비우지 않는 구경꾼(비면 싹쓸이)
    processPlayerAction(s, 'dock', rng0); // 부둣가 1장 — 0번째 동물(인어)
    expect(s.stacks.mermaid.map(c => c.num)).toEqual([1]);
    processPass(s);
    const { events } = processPlayerAction(s, 'forest_road', rng0); // 숲길 4장 — 모두 토끼 → 4장 짝
    expect(s.stacks.rabbit.filter(c => c.collectedBy === 'B').length).toBe(4);
    expect(s.teams.B.exp.rabbit).toBe(8); // 4장 × 승격 전 2배
    expect(events.some(e => e.type === 'skillApplied')).toBe(false);
    expect(s.teams.B.hp).toBe(500);
    expect(s.pendingChoice).toBe('B');
  });

  it('짝은 체력 · 증폭 · 약화를 건드리지 않는다 — 특허랑이 짝으로도 판이 끝나지 않는다', () => {
    const s = newGame();
    for (const a of ANIMALS) s.stacks[a] = [];
    s.teams.A.pendingMultiplier = 3;
    s.enhance!.weak.A = { turns: 2, pct: 20 };
    s.teams.B.hp = 1;
    s.stacks.tiger.push({ id: 90003, animal: 'tiger', num: 1, collectedBy: null });
    s.stacks.rabbit.push({ id: 90005, animal: 'rabbit', num: 1, collectedBy: null }); // 싹쓸이를 피하는 구경꾼
    const { events } = processPlayerAction(s, 'dock', () => 0.99); // 부둣가 마지막 동물(호랑이) 3장 → 4장 짝
    expect(events.some(e => e.type === 'collect' && e.animal === 'tiger')).toBe(true);
    expect(events.some(e => e.type === 'skillApplied' || e.type === 'gameEnd')).toBe(false);
    expect(s.phase).toBe('playing');
    expect(s.teams.B.hp).toBe(1);
    expect(s.teams.A.pendingMultiplier).toBe(3);
    expect(s.enhance!.weak.A).toEqual({ turns: 2, pct: 20 });
    expect(s.pendingChoice).toBe('A');
  });
});

describe('강화 판 기술', () => {
  it('기술을 써도 경험치가 줄지 않는다', () => {
    const s = newGame();
    setLevel(s, 'A', 'rabbit', 3);
    toChoice(s);
    const before = s.teams.A.exp.rabbit;
    processSkillChoice(s, 'rabbit');
    // 줄지 않고 오히려 쓴 카드에 경험치가 붙는다(2026-11-07 — 실용신양 · 상표토끼 +1, 디자인어 · 특허랑이 +2)
    expect(s.teams.A.exp.rabbit).toBe(before + ENHANCE_USE_EXP.rabbit);
  });

  // 즉시 회복 · 지속 회복 턴 · 한 턴의 양 = 즉시 회복의 50%(2026-11-07 — 중첩 없음)
  // 처음 값 × (1 + 승격 %) — 능력을 고르지 않았으면 레벨만으로는 그대로이고 승격에서만 뛴다
  it.each([
    ['tiger', [1, 2, 3, 5, 7], [60, 60, 120, 192, 252]],
    ['rabbit', [1, 3, 4, 8, 11], [50, 50, 100, 160, 210]],
    ['sheep', [1, 3, 4, 8, 11], [3, 3, 5, 6, 8]],
    ['mermaid', [1, 2, 3, 5, 7], [1.4, 1.4, 1.6, 1.8, 2]],
  ] as const)('%s — 승격마다 효과가 뛴다', (animal, levels, want) => {
    const got = levels.map(level => {
      const s = newGame({ targetScore: 5000 });
      setLevel(s, 'A', animal, level);
      toChoice(s);
      processSkillChoice(s, animal);
      return animal === 'tiger' ? 5000 - s.teams.B.hp : animal === 'rabbit' ? s.teams.A.hp - 5000
        : animal === 'sheep' ? s.teams.A.pendingExtraDraws : s.teams.A.pendingMultiplier;
    });
    expect(got).toEqual([...want]);
  });

  it('상표토끼 보호막은 상한 없이 쌓인다', () => {
    const s = newGame();
    s.enhance!.tree.A.cards.rabbit.picks.R1 = 1;
    s.enhance!.shield = { A: 3000, B: 0 };
    toChoice(s);
    expect(processSkillChoice(s, 'rabbit').events[0]).toMatchObject({ shieldAdded: 15 }); // 50의 30%
    expect(s.enhance!.shield!.A).toBe(3015);
  });

  it('디자인어의 증폭은 다음 기술의 효과에 곱해지고, 쓴 뒤 사라진다', () => {
    const s = newGame();
    toChoice(s);
    processSkillChoice(s, 'mermaid'); // +40%
    expect(s.teams.A.pendingMultiplier).toBe(1.4);
    cycle(s);
    processSkillChoice(s, 'tiger');
    expect(s.teams.B.hp).toBe(500 - Math.round(TREE_BASE.tiger * 1.4));
    expect(s.teams.A.pendingMultiplier).toBe(1);
  });

  it('쿨타임 — 특허랑이 Lv.1은 쓴 다음 내 차례 하나를 쉬고, 그다음 차례에 다시 열린다', () => {
    const s = newGame();
    toChoice(s);
    processSkillChoice(s, 'tiger');
    expect(s.enhance!.cooldowns.A.tiger).toBe(1);
    cycle(s);
    expect(eligibleAnimals(s, 'A')).not.toContain('tiger');
    expect(processSkillChoice(s, 'tiger').events).toEqual([]);
    processPass(s);
    cycle(s);
    expect(s.enhance!.cooldowns.A.tiger).toBe(0);
    expect(eligibleAnimals(s, 'A')).toContain('tiger');
  });

  it('쿨타임 — 상표토끼는 브론즈면 매 차례 쓸 수 있고, 실버(Lv.4)부터 한 차례 쉰다', () => {
    const s = newGame();
    setLevel(s, 'A', 'rabbit', 2);
    toChoice(s);
    processSkillChoice(s, 'rabbit');
    expect(s.enhance!.cooldowns.A.rabbit).toBe(0);
    setLevel(s, 'A', 'rabbit', 4);
    cycle(s);
    processSkillChoice(s, 'rabbit');
    expect(s.enhance!.cooldowns.A.rabbit).toBe(1);
  });

  it('쿨타임 — 한 차례 2장 판에서 두 번째 기술을 골라도 앞서 쓴 카드의 남은 쿨타임은 줄지 않는다(화면 표시)', () => {
    const s = newGame({ skillGrowth: true, skillGrowthTurns: 1, skillGrowthMax: 2 });
    s.skillsPerTurn = 2;
    toChoice(s);
    processSkillChoice(s, 'tiger');
    // 첫 장 뒤 — 아직 내 차례(기술 하나 더). 저장값에는 이 차례 몫(+1)이 들어 있지만 화면에는 쿨타임 그대로 보인다
    expect(s.pendingChoice).toBe('A');
    expect(s.enhance!.usedThisTurn).toEqual(['tiger']);
    expect(eligibleAnimals(s, 'A')).not.toContain('tiger');
    expect(enhanceCooldownShown(s, 'A', 'tiger')).toBe(enhanceCooldownOf(s, 'A', 'tiger'));
    // 두 번째 장으로 차례가 끝나도 같은 숫자다 — 고른 횟수가 아니라 내 차례가 끝날 때만 준다
    processSkillChoice(s, 'rabbit');
    expect(s.activeTeam).toBe('B');
    expect(s.enhance!.usedThisTurn).toEqual([]);
    expect(enhanceCooldownShown(s, 'A', 'tiger')).toBe(enhanceCooldownOf(s, 'A', 'tiger'));
    // 쿨타임 0인 상표토끼는 쓴 차례에만 잠기고(화면 0 = "다음 차례에 다시") 다음 내 차례에 바로 열린다
    expect(s.enhance!.cooldowns.A.rabbit).toBe(0);
    cycle(s);
    expect(eligibleAnimals(s, 'A')).toContain('rabbit');
    expect(eligibleAnimals(s, 'A')).not.toContain('tiger');
    expect(enhanceCooldownShown(s, 'A', 'tiger')).toBe(1);
  });
});

// 출혈 · 지속 회복을 거는 법, 약화 · 빈틈 · 회복 방해 · 정화 · 쿨타임 줄이기는 skillTreeCombat · skillTreeSupport.test.ts가 잰다
describe('강화 판 지속 효과', () => {
  it('출혈과 지속 회복이 함께 있으면 출혈이 먼저 — 출혈로 0이 되면 회복 없이 진다', () => {
    const s = newGame({ targetScore: 200 });
    s.enhance!.bleed.A = { turns: 2, amount: 20 };
    s.enhance!.regen.A = { turns: 2, amount: 30 };
    s.activeTeam = 'A';
    toChoice(s);
    const { events } = processPass(s);
    const ticks = events.filter(e => e.type === 'enhanceTick');
    expect(ticks.map(e => (e as { kind: string }).kind)).toEqual(['bleed', 'regen']);
    expect(s.teams.A.hp).toBe(210);

    const t = newGame({ targetScore: 200 });
    t.teams.A.hp = 15;
    t.enhance!.bleed.A = { turns: 2, amount: 20 };
    t.enhance!.regen.A = { turns: 2, amount: 30 };
    t.activeTeam = 'A';
    toChoice(t);
    const end = processPass(t).events;
    expect(end.filter(e => e.type === 'enhanceTick')).toHaveLength(1);
    expect(t.phase).toBe('ended');
    expect(t.winner).toBe('B');
  });
});

describe('강화 판 한계', () => {
  it(`예약 뽑기는 일반 판의 SHEEP_SAFETY_CAP(${SHEEP_SAFETY_CAP})에서 자르지 않고, 상한도 없다(1000 단위는 카드 한 장)`, () => {
    const s = newGame();
    s.teams.A.pendingExtraDraws = 100;
    const { events } = processPlayerAction(s, 'house', rng0);
    expect(events.find(e => e.type === 'bonusDraws')).toMatchObject({ total: 100 });
    // 실용신양 예약 뽑기도 누른 장소에서(2026-11-02) — 100장을 동물마다 센 뒤 배수 카드로(rng0이면 모두 토끼 → ×100 한 장). 축제 뽑기도 모두 오두막
    expect(events.find(e => e.type === 'bonusDraws')).toMatchObject({ count: 1, total: 100 });
    expect(events.filter(e => e.type === 'draw').every(e => e.type === 'draw' && e.place === 'house')).toBe(true);
    expect(events.some(e => e.type === 'festivalDraws')).toBe(false);
    expect(events.find(e => e.type === 'placeDraws')).toMatchObject({ total: 1 });
    expect(s.teams.A.pendingExtraDraws).toBe(0);

    const t = newGame();
    t.teams.A.pendingExtraDraws = 256 * 100;
    const big = processPlayerAction(t, 'house', rng0).events;
    // rng0이면 모두 토끼 — 25600장 = ×20000 무지개 + ×5000 다이아 + ×100 여섯 장
    expect(big.find(e => e.type === 'bonusDraws')).toMatchObject({ total: 25600, count: 8 });
    expect(t.teams.A.pendingExtraDraws).toBe(0);

    // 10만 장 넘게는 근사로 나눈다 — 합은 정확히 맞고, 카드 수는 동물마다 몇 장뿐이다
    const u = newGame();
    u.teams.A.pendingExtraDraws = 5_000_000;
    let seed = 7;
    const rngL = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const huge = processPlayerAction(u, 'river_road', rngL).events;
    const bd = huge.find(e => e.type === 'bonusDraws');
    expect(bd).toMatchObject({ total: 5_000_000 });
    expect(bd && bd.type === 'bonusDraws' && bd.count).toBeLessThan(60);
  });

  it('체력은 고르지 않는다 — 방은 무엇을 보내도 900(팀전 600), 엔진을 곧장 부르면 상한 5만까지', () => {
    expect(SETTINGS_LIMITS.targetScore.max).toBe(50000);
    expect(ENHANCE_TARGET_SCORE_MAX).toBe(50000);
    expect(clampEnhanceSettings({ targetScore: 2000 }).targetScore).toBe(900);
    expect(clampEnhanceSettings({ targetScore: 1e12 }, true).targetScore).toBe(600);
    const s = initEnhanceGame(['나'], ['CPU'], rng0, { ...ENHANCE_SETTINGS, targetScore: 99999 });
    expect(s.settings.targetScore).toBe(50000);
    expect(s.teams.A.hp).toBe(50000);
  });
});

describe('연출 유예 — 컴퓨터의 다음 수가 큰 연쇄 뽑기 연출 도중에 오지 않게', () => {
  it('예약 뽑기 롤 하나는 장수와 무관하게 마지막 장까지 5초 안에 끝난다(적으면 0.3초 간격 그대로)', () => {
    // 화면: 마지막 장 시작 + 울 볼 0.5초 + 슬롯 1.35초
    const rollMs = (n: number) => (n - 1) * rollDrawStep(n) + 500 + 1350;
    expect(rollDrawStep(5)).toBe(300);
    expect(rollDrawStep(11)).toBe(300);
    for (const n of [12, 17, 40, 100, 300]) expect(rollMs(n)).toBeLessThanOrEqual(5000);
  });

  // 카드 강화 판 — 많이 뽑을수록 빨라진다(shared planDraws, 2026-12-03)
  const drawOf = (pending: number, seed = 11) => {
    const s = newGame();
    s.teams.A.pendingExtraDraws = pending;
    let x = seed;
    const rng = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
    return processPlayerAction(s, 'forest_road', rng).events.filter(e => /draw/i.test(e.type));
  };

  it.each([40, 95, 300, 999, 10_000, 100_000, 1_000_000])('%i장을 뽑아도 전체 연출은 8초 안이고, 컴퓨터도 그만큼만 기다린다', pending => {
    const events = drawOf(pending);
    const ms = drawPlanMs(planDraws(events, true));
    expect(ms).toBeLessThanOrEqual(8000);
    expect(settleGraceMs(events, true)).toBe(ms);
  });

  it('장당 빠르기 — 10장까지 기본 속도, 십만 장부터 두 배(그보다 빨라지지 않는다)', () => {
    expect([1, 10, 1000, 100_000, 10_000_000].map(drawPace)).toEqual([1, 1, 0.75, 0.5, 0.5]);
    expect(planDraws(drawOf(0), true).every(d => d.timing.slot === DRAW_TIMING.slot)).toBe(true);
  });

  it('큰 카드는 겹쳐 떠오르지 않는다 — 앞 카드가 닿은 뒤에 다음 장이 나온다', () => {
    for (const n of [4, 100, 999, 5000, 100_000]) for (const d of planDraws(drawOf(n), true)) if (d.slam) expect(d.next).toBeGreaterThanOrEqual(d.slam.land);
  });

  it('백 장부터는 동물마다 가장 큰 카드 한 장만 쿵 떨어진다(그 아래는 ×5부터 모두)', () => {
    const slamNums = (pending: number) => {
      const events = drawOf(pending);
      const plan = planDraws(events, true);
      const draws = events.flatMap(e => (e.type === 'draw' ? [e.card] : []));
      return { draws, slammed: draws.filter((_, i) => plan[i].slam) };
    };
    const big = slamNums(20_000);
    expect(big.slammed.length).toBe(new Set(big.draws.map(c => c.animal)).size);
    for (const c of big.slammed) expect(c.num).toBe(Math.max(...big.draws.filter(d => d.animal === c.animal).map(d => d.num)));
    const mid = slamNums(60);
    expect(mid.slammed.length).toBe(mid.draws.filter(c => c.num >= 5).length);
  });

  it('보통의 뽑기(일반 판 크기)는 예전 근사식 그대로다', () => {
    const s = newGame();
    s.teams.A.pendingExtraDraws = 3;
    const { events } = processPlayerAction(s, 'house', rng0);
    expect(settleGraceMs(events)).toBeLessThanOrEqual(15_000);
  });
});

describe('강화 판 한 차례 여러 장', () => {
  it('기본 규칙 — 12턴마다 한 장씩 늘어 최대 2장: 1~12턴 1장 · 13턴부터 2장', () => {
    expect([1, 12, 13, 24, 25, 100].map(t => enhanceSkillsPerTurn(t))).toEqual([1, 1, 2, 2, 2, 2]);
  });

  it('방 규칙 — 끄면 언제나 1장, 주기·최대 장수를 바꿀 수 있다(최대 4장)', () => {
    const off = { skillGrowth: false, skillGrowthTurns: 15, skillGrowthMax: 3 };
    expect([1, 16, 31, 200].map(t => enhanceSkillsPerTurn(t, off))).toEqual([1, 1, 1, 1]);
    const fast = { skillGrowth: true, skillGrowthTurns: 5, skillGrowthMax: 4 };
    expect([1, 5, 6, 11, 16, 100].map(t => enhanceSkillsPerTurn(t, fast))).toEqual([1, 1, 2, 3, 4, 4]);
    // 범위 밖은 잘린다 — 최대 장수 2~4, 주기 0~999
    const clamped = clampEnhanceSettings({ skillGrowthMax: 9, skillGrowthTurns: -3 });
    expect(clamped.skillGrowthMax).toBe(4);
    expect(clamped.skillGrowthTurns).toBe(0);
    // 주기 0 — 첫 턴부터 최대 장수
    const now = { skillGrowth: true, skillGrowthTurns: 0, skillGrowthMax: 3 };
    expect([1, 2, 50].map(t => enhanceSkillsPerTurn(t, now))).toEqual([3, 3, 3]);
    expect(clampEnhanceSettings({ skillGrowth: 'yes' as unknown as boolean }).skillGrowth).toBe(true);
  });

  it('주기 0이면 시작하자마자 최대 장수를 쓴다(팀전 1:1 · 개인전 모두, 끈 판은 1장)', () => {
    const s = newGame({ skillGrowth: true, skillGrowthTurns: 0, skillGrowthMax: 4 });
    expect(s.skillsPerTurn).toBe(4);
    toChoice(s);
    processPass(s);
    expect(s.skillsPerTurn).toBe(4);
    const ind = initIndividualGame(['p1', 'p2', 'p3'].map((side, i) => ({ side, nickname: side, color: PLAYER_COLORS[i].id })), rng0, { ...ENHANCE_SETTINGS, festivalTurn: 999, secondComp: 'off', skillGrowth: true, skillGrowthTurns: 0, skillGrowthMax: 3 }, true);
    expect(ind.skillsPerTurn).toBe(3);
    expect(newGame({ skillGrowth: false, skillGrowthTurns: 0 }).skillsPerTurn).toBe(1);
  });

  it('끈 판은 턴이 올라도 1장, 켠 판은 정한 주기대로 는다', () => {
    const off = newGame({ skillGrowth: false });
    while (off.turn < 40) { toChoice(off); processPass(off); }
    expect(off.skillsPerTurn).toBe(1);
    const on = newGame({ skillGrowthTurns: 3, skillGrowthMax: 4 });
    while (on.turn < 4) { toChoice(on); processPass(on); }
    expect(on.skillsPerTurn).toBe(2);
    while (on.turn < 10) { toChoice(on); processPass(on); }
    expect(on.skillsPerTurn).toBe(4);
  });

  it('턴이 13이 되는 순간 판의 skillsPerTurn이 2가 되고, 그 뒤로는 늘지 않는다(기본 최대 2장)', () => {
    const s = newGame();
    expect(s.skillsPerTurn).toBe(1);
    while (s.turn < 13) { toChoice(s); processPass(s); }
    expect(s.skillsPerTurn).toBe(2);
    while (s.turn < 40) { toChoice(s); processPass(s); }
    expect(s.skillsPerTurn).toBe(2);
  });

  it('2장 차례 — 첫 기술 뒤에도 기술 단계가 남고, 쓴 카드는 다시 못 쓰며, 두 번째 기술로 차례가 넘어간다', () => {
    const s = newGame();
    s.skillsPerTurn = 2;
    toChoice(s);
    processSkillChoice(s, 'rabbit');
    expect(s.pendingChoice).toBe('A');
    expect(s.activeTeam).toBe('A');
    expect(s.skillsUsedThisTurn).toBe(1);
    expect(eligibleAnimals(s, 'A')).not.toContain('rabbit'); // 쿨타임 0 카드도 그 차례 안에서는 잠긴다
    expect(processSkillChoice(s, 'rabbit').events).toEqual([]);
    processSkillChoice(s, 'sheep');
    expect(s.pendingChoice).toBeNull();
    expect(s.activeTeam).toBe('B');
    expect(s.skillsUsedThisTurn).toBe(0);
    // 쿨타임 0이던 두 카드는 내 차례가 끝나며 다시 열린다
    expect(s.enhance!.cooldowns.A.rabbit).toBe(0);
    expect(s.enhance!.cooldowns.A.sheep).toBe(0);
  });

  it('디자인어를 먼저 쓰면 같은 차례의 다음 기술에 배율이 걸린다', () => {
    const s = newGame();
    s.skillsPerTurn = 2;
    const hp = s.teams.A.hp;
    toChoice(s);
    processSkillChoice(s, 'mermaid'); // +40%
    processSkillChoice(s, 'rabbit');  // +50 × 1.4
    expect(s.teams.A.hp).toBe(hp + 70);
    expect(s.activeTeam).toBe('B');
  });

  it('남은 장수가 있어도 쓸 카드가 없으면 차례가 넘어간다', () => {
    const s = newGame();
    s.skillsPerTurn = 3;
    s.enhance!.cooldowns.A = { sheep: 0, rabbit: 2, mermaid: 2, tiger: 2 };
    toChoice(s);
    processSkillChoice(s, 'sheep');
    expect(s.activeTeam).toBe('B');
  });

  it('첫 기술로 이기면 거기서 끝난다', () => {
    const s = newGame();
    s.skillsPerTurn = 2;
    setLevel(s, 'A', 'tiger', 5);
    s.teams.B.hp = 5;
    toChoice(s);
    processSkillChoice(s, 'tiger');
    expect(s.phase).toBe('ended');
    expect(s.winner).toBe('A');
  });

  it('시간초과 — 첫 장은 서버가 대신 고르고, 이미 쓴 뒤라면 더 고르지 않고 차례만 끝낸다', () => {
    const s = newGame();
    s.skillsPerTurn = 3;
    toChoice(s);
    const first = processTimeout(s, rng0);
    expect(first.events[0]).toMatchObject({ type: 'timeoutChoice' });
    expect((first.events[0] as { animal: Animal | null }).animal).not.toBeNull();
    expect(s.pendingChoice).toBe('A');
    const second = processTimeout(s, rng0);
    expect(second.events[0]).toEqual({ type: 'timeoutChoice', animal: null });
    expect(s.activeTeam).toBe('B');
  });
});

describe('강화 판 끝', () => {
  it('턴 제한이 없다 — 20턴이 지나도 체력이 승부를 가르기 전까지 계속된다', () => {
    const s = newGame();
    expect(maxTurnOf(s)).toBe(Infinity);
    for (let i = 0; i < 60 && s.phase === 'playing'; i++) {
      toChoice(s); // 뽑지 않는다 — 짝 효과로 체력이 움직여 판이 끝나지 않게
      processPass(s);
    }
    expect(s.turn).toBeGreaterThan(25);
    expect(s.phase).toBe('playing');
  });

  it('상대 체력을 0으로 만들면 그 자리에서 이긴다', () => {
    const s = newGame();
    setLevel(s, 'A', 'tiger', 5);
    s.teams.B.hp = 5;
    toChoice(s);
    const { events } = processSkillChoice(s, 'tiger');
    expect(s.phase).toBe('ended');
    expect(s.winner).toBe('A');
    expect(events.at(-1)).toEqual({ type: 'gameEnd', winner: 'A', reason: 'knockout' });
  });

  it('목표 체력(목표 점수 × 2)에 닿으면 그 자리에서 이긴다', () => {
    const s = newGame();
    setLevel(s, 'A', 'rabbit', 5);
    s.teams.A.hp = 990;
    toChoice(s);
    processSkillChoice(s, 'rabbit');
    expect(s.phase).toBe('ended');
    expect(s.winner).toBe('A');
  });
});

// ─── 방 — 혼자 놀기 '카드 강화'로 시작하고 컴퓨터가 B로 둔다 ─────────────────
interface FakeSocket { readyState: number; sent: ServerMessage[]; send(data: string): void }
function fakeSocket(): FakeSocket {
  const sent: ServerMessage[] = [];
  return { readyState: 1, sent, send(d: string) { sent.push(JSON.parse(d) as ServerMessage); } };
}
function lastState(ws: FakeSocket): ClientGameState {
  for (let i = ws.sent.length - 1; i >= 0; i--) {
    const m = ws.sent[i];
    if (m.type === 'gameStart' || m.type === 'actionResult' || m.type === 'gameSnapshot') return m.state;
  }
  throw new Error('상태가 없다');
}

describe('방 — 카드 강화 혼자 놀기', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

  it('혼자 놀기와 같은 팀전 1:1(A 나 · B 컴퓨터)로 시작하고 강화 상태·규칙이 실린다', () => {
    const ws = fakeSocket();
    const room = new Room('ENH1', () => {});
    room.addSoloPlayer(ws as never, 'me', '나', '민트팀', { ...ENHANCE_SETTINGS }, true);
    room.startSoloGame();
    const s = lastState(ws);
    expect(s.mode).toBe('team');
    expect(s.enhance).toBeDefined();
    expect(s.memberIds).toEqual({ A: ['me'], B: ['CPU'] });
    expect(s.teamNames.A).toBe('민트팀');
    expect(s.settings.targetScore).toBe(900); // 고르지 않는다(스킬 트리 — 2026-12-31)
    expect(s.settings.festivalTurn).toBe(3); // 도토리 축제(카드 고르기) 3 · 7 · 11 …턴(2026-11-07)
    expect(s.settings.drawGrowthTurns).toBe(1);
    expect(s.settings.festivalDrawIncreaseInterval).toBe(4);
    expect(s.settings.skillGrowthTurns).toBe(12);
    expect(s.settings.skillGrowthMax).toBe(2);
    expect(s.teams.A.hp).toBe(900);
    expect(s.settings.drawTimeSec).toBe(15);
    expect(s.pauseUnlimited).toBe(true);
  });

  it('내가 차례를 넘기면 컴퓨터(B)가 장소를 고르고 기술 단계까지 마쳐 내 차례로 돌아온다', () => {
    const ws = fakeSocket();
    const room = new Room('ENH2', () => {});
    room.addSoloPlayer(ws as never, 'me', '나', undefined, { ...ENHANCE_SETTINGS }, true);
    room.startSoloGame();
    room.handleDrawCard('me', 'house');
    room.handlePassSkill('me');
    expect(lastState(ws).activeTeam).toBe('B');
    // 컴퓨터의 두 수(장소 2.2~3.2초 + 연출 유예 + 기술 1~1.5초)만큼 — 짝 효과가 여럿 겹치면 유예가 길어져 12초로는 가끔 모자랐다.
    // 넉넉히 잡아도 된다: 내 뽑기 제한시간(15초)은 내 차례가 돌아온 순간부터 센다.
    jest.advanceTimersByTime(20_000);
    const s = lastState(ws);
    expect(s.activeTeam).toBe('A');
    expect(s.pendingChoice).toBeNull();
    expect(ws.sent.some(m => m.type === 'error')).toBe(false);
  });

  it('한 차례 2장 — 컴퓨터도 기술을 연달아 두 번 쓴다(쓸 카드가 남아 있으면)', () => {
    const ws = fakeSocket();
    const room = new Room('ENH3', () => {});
    room.addSoloPlayer(ws as never, 'me', '나', undefined, { ...ENHANCE_SETTINGS, cardUnlock: 'start' }, true);
    room.startSoloGame();
    const st = (room as unknown as { state: GameState }).state;
    st.skillsPerTurn = 2;
    st.enhance!.cooldowns.B = { sheep: 0, rabbit: 0, mermaid: 2, tiger: 2 }; // 양·토끼 둘만 열어 둔다
    room.handleDrawCard('me', 'house');
    room.handlePassSkill('me');
    jest.advanceTimersByTime(20_000);
    const bSkills = ws.sent.flatMap(m => (m.type === 'actionResult' ? m.events : []))
      .filter(e => e.type === 'skillApplied' && e.team === 'B');
    expect(bSkills.length).toBe(2);
    expect(lastState(ws).activeTeam).toBe('A');
    expect(ws.sent.some(m => m.type === 'error')).toBe(false);
  });

  it('감정표현 — 강화 판은 내 편(A)으로 되돌려 주고, 일반 혼자 놀기는 조용히 버린다', () => {
    const ws = fakeSocket();
    const room = new Room('ENH4', () => {});
    room.addSoloPlayer(ws as never, 'me', '나', undefined, { ...ENHANCE_SETTINGS }, true);
    room.startSoloGame();
    room.handleEmote('me', 'default/tiger_happy');
    expect(ws.sent.filter(m => m.type === 'emote')).toEqual([{ type: 'emote', side: 'A', emoteId: 'default/tiger_happy' }]);

    const plain = fakeSocket();
    const normal = new Room('ENH5', () => {});
    normal.addSoloPlayer(plain as never, 'me', '나', undefined, undefined, false);
    normal.startSoloGame();
    normal.handleEmote('me', 'default/tiger_happy');
    expect(plain.sent.some(m => m.type === 'emote')).toBe(false);
    expect(plain.sent.some(m => m.type === 'error')).toBe(false);
  });
});

describe('후공 보상 (secondComp)', () => {
  const rng0 = () => 0;
  const expOf = (s: GameState, side: string) => s.teams[side].exp;

  it('1:1 — 강이면 후공만 양·토끼 +5 · 인어·호랑이 +8, 약이면 +3/+5, 끔이면 0', () => {
    const want = { off: [0, 0], weak: [3, 5], strong: [5, 8] } as const;
    for (const comp of ['off', 'weak', 'strong'] as const) {
      const s = initEnhanceGame(['a'], ['b'], rng0, { secondComp: comp, festivalTurn: 999 });
      const [first, second] = s.turnOrder;
      expect(expOf(s, first)).toEqual({ sheep: 0, rabbit: 0, mermaid: 0, tiger: 0 });
      const [small, big] = want[comp];
      expect(expOf(s, second)).toEqual({ sheep: small, rabbit: small, mermaid: big, tiger: big });
    }
  });

  it('3명 이상 — 자리 비례(선 0 · 가운데 절반 · 마지막이 1:1 후공과 같은 몫)', () => {
    const players = ['p1', 'p2', 'p3'].map((side, i) => ({ side, nickname: side, color: PLAYER_COLORS[i].id }));
    const s = initIndividualGame(players, rng0, { ...ENHANCE_SETTINGS, secondComp: 'strong', festivalTurn: 999 }, true);
    const [a, b, c] = s.turnOrder;
    expect(expOf(s, a).tiger).toBe(0);
    expect(expOf(s, b)).toEqual({ sheep: 3, rabbit: 3, mermaid: 4, tiger: 4 });
    expect(expOf(s, c)).toEqual({ sheep: 5, rabbit: 5, mermaid: 8, tiger: 8 });
  });

  it('잘못된 값은 끔으로 — 강화 판 기본값은 약', () => {
    expect(clampSettings({ secondComp: 'max' as never }).secondComp).toBe('off');
    expect(clampEnhanceSettings(undefined).secondComp).toBe('weak');
  });
});

describe('승리 방식 — 섬멸전 · 번영전(2026-11-17)', () => {
  it('시작 체력 — 섬멸전은 가득(목표 체력 = 승리선), 번영전은 0, 기본은 그 절반(2026-11-28)', () => {
    expect(newGame({ targetScore: 200, winMode: 'annihilate' }).teams.A.hp).toBe(400);
    expect(newGame({ targetScore: 200, winMode: 'recovery' }).teams.B.hp).toBe(0);
    expect(newGame({ targetScore: 200 }).teams.A.hp).toBe(200);
    const players = ['p1', 'p2', 'p3'].map((side, i) => ({ side, nickname: side, color: PLAYER_COLORS[i].id }));
    const ind = initIndividualGame(players, rng0, { ...ENHANCE_SETTINGS, targetScore: 200, winMode: 'annihilate', festivalTurn: 999 }, true);
    expect(Object.values(ind.teams).map(t => t.hp)).toEqual([400, 400, 400]);
  });

  it('섬멸전 — 회복은 목표 체력까지만 오르고, 이벤트도 실제로 오른 양만 싣는다 · 보호막도 같은 상한(2026-11-28)', () => {
    const s = newGame({ targetScore: 200, winMode: 'annihilate' });
    setLevel(s, 'A', 'rabbit', 11);
    s.teams.A.hp = 390;
    toChoice(s);
    const { events } = processSkillChoice(s, 'rabbit');
    expect(s.teams.A.hp).toBe(400);
    expect(events.find(e => e.type === 'skillApplied')).toMatchObject({ myHpDelta: 10 });
    expect(s.enhance!.shield?.A ?? 0).toBeLessThanOrEqual(400);
    const before = s.enhance!.shield?.A ?? 0;
    expect(addShield(s, 'A', 100000)).toBe(400 - before);
    expect(s.enhance!.shield!.A).toBe(400);
    // 기본 판은 상한 없음
    const n = newGame({ targetScore: 200 });
    addShield(n, 'A', 100000);
    expect(n.enhance!.shield!.A).toBe(100000);
  });

  it('섬멸전: 상표토끼로 승리선에 닿아도 끝나지 않고(체력은 목표 체력에서 멈춘다), 특허랑이로 체력 0이면 끝난다', () => {
    const s = newGame({ targetScore: 200, winMode: 'annihilate' });
    setLevel(s, 'A', 'rabbit', 11);
    s.teams.A.hp = 399;
    toChoice(s);
    processSkillChoice(s, 'rabbit');
    expect(s.teams.A.hp).toBe(400);
    expect(s.phase).toBe('playing');

    const t = newGame({ targetScore: 200, winMode: 'annihilate' });
    setLevel(t, 'A', 'tiger', 11);
    t.teams.B.hp = 10;
    toChoice(t);
    const { events } = processSkillChoice(t, 'tiger');
    expect(t.phase).toBe('ended');
    expect(events.find(e => e.type === 'gameEnd')).toMatchObject({ winner: 'A' });
  });

  it('번영전: 체력 0이어도 지지 않고(지속 회복도 든다), 승리선 도달로만 끝난다', () => {
    const s = newGame({ targetScore: 200, winMode: 'recovery' });
    setLevel(s, 'A', 'tiger', 11);
    s.teams.B.hp = 10;
    toChoice(s);
    processSkillChoice(s, 'tiger');
    expect(s.teams.B.hp).toBe(0);
    expect(s.phase).toBe('playing');

    const t = newGame({ targetScore: 200, winMode: 'recovery' });
    setLevel(t, 'A', 'rabbit', 11);
    t.teams.A.hp = 390;
    toChoice(t);
    const { events } = processSkillChoice(t, 'rabbit');
    expect(t.phase).toBe('ended');
    expect(events.find(e => e.type === 'gameEnd')).toMatchObject({ winner: 'A' });
  });

  it('일반 판은 승리 방식을 읽지 않는다', () => {
    const s = initGame(['나'], ['상대'], rng0, { ...DEFAULT_SETTINGS, winMode: 'recovery' });
    s.teams.B.hp = 0;
    expect(checkKnockout(s)).toEqual([expect.objectContaining({ type: 'gameEnd', winner: 'A' })]);
  });
});
