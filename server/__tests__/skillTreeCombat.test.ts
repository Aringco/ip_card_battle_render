import {
  ACORN_CAPS, ENHANCE_BLEED_MAX_TURNS, ENHANCE_SETTINGS, ENHANCE_WIN_BUFF, TREE, TREE_BASE, TREE_PROMO, THRESHOLDS,
  animalOfTree, burstDamageOf, estimateAttack, rabbitPlan, startHpOf, tigerPlan,
} from 'shared';
import type { GameEvent, GameState, SideId, TreeCardId, WinMode } from 'shared';
import type { Cast, CastResult } from '../engine/enhance/cast';
import { castRabbit } from '../engine/enhance/rabbit';
import { castTiger } from '../engine/enhance/tiger';
import { applyEnhanceSkill } from '../engine/skills';
import { initEnhanceGame } from '../engine/turnManager';

/** 스킬 트리의 공격 · 회복 — 특허랑이 14장 · 상표토끼 14장(docs/SKILL_TREE_CONCEPT.md §4-1 · §4-2) */

const never = (): number => { throw new Error('확률이 0이면 rng를 부르지 않는다'); };
/** 차례대로 값을 내놓는 rng — 다 쓰고 또 부르면 실패 */
const seq = (...xs: number[]) => () => (xs.length > 0 ? xs.shift()! : never());
const HIT = 0.99;
const MISS = 0;

function newGame(winMode: WinMode = 'normal'): GameState {
  return initEnhanceGame(['나'], ['상대'], () => 0, {
    ...ENHANCE_SETTINGS, firstTeam: 'A', secondComp: 'off', festivalTurn: 999, cardUnlock: 'start', winMode,
  });
}
function pick(s: GameState, side: SideId, ...ids: Array<TreeCardId | [TreeCardId, number]>): void {
  for (const x of ids) {
    const [id, n] = typeof x === 'string' ? [x, 1] : x;
    s.enhance!.tree[side].cards[animalOfTree(id)].picks[id] = n;
  }
}
const give = (s: GameState, side: SideId, id: string) => s.enhance!.acorn!.sides[side].owned.push({ id, tier: 1, turn: 1 });
const cast = (s: GameState, extra: Partial<Cast> = {}): Cast =>
  ({ state: s, side: 'A', to: 'A', target: 'B', rng: never, opts: { ally: 'A' }, copy: false, after: [], ...extra });
const tiger = (s: GameState, rng: () => number = never, extra: Partial<Cast> = {}): CastResult => castTiger(cast(s, { rng, ...extra }));
const rabbit = (s: GameState, rng: () => number = never, extra: Partial<Cast> = {}): CastResult => castRabbit(cast(s, { rng, ...extra }));
const amounts = (r: CastResult, kind: string) => r.procs.filter(p => p.kind === kind).map(p => p.amount);

const ATK = TREE_BASE.tiger;
const HEAL = TREE_BASE.rabbit;
const START = startHpOf(ENHANCE_SETTINGS);
const pct = (n: number, p: number) => Math.round((n * p) / 100);

describe('특허랑이 — 레벨업 카드', () => {
  it('아무것도 안 골랐으면 한 타뿐이고 출혈 · 회복 방해가 없다', () => {
    const s = newGame();
    const r = tiger(s);
    expect(r.hits).toEqual([{ damage: ATK, absorbed: 0, hpAfter: START - ATK }]);
    expect(r).toMatchObject({ myHpDelta: 0, oppHpDelta: -ATK, procs: [] });
    expect(r.bleedAdded ?? r.healCutAdded ?? r.evaded).toBeUndefined();
    expect(s.teams.B.hp).toBe(START - ATK);
    expect(s.enhance!.tree.B.struck).toBe(true);
  });

  it('T0 기본 공격력 — base %만큼 처음 값에 견주어 오르고, 승격과 더해진다', () => {
    const s = newGame();
    s.enhance!.tree.A.cards.tiger.base = 30;
    s.teams.A.exp.tiger = THRESHOLDS.tiger * 2; // Lv.3 실버
    expect(tiger(s).oppHpDelta).toBe(-pct(ATK, 100 + TREE_PROMO.tiger.silver + 30));
  });

  it('T1 할퀴기 횟수 — 타마다 따로 들고, 덧붙는 타는 25%다', () => {
    const s = newGame();
    pick(s, 'A', ['T1', 3]);
    const extra = pct(ATK, TREE.extraHit);
    expect(tiger(s).hits!.map(h => h.damage)).toEqual([ATK, extra, extra, extra]);
  });

  it('T2 출혈 · T3 출혈량 — 체력에 든 피해의 합으로 한 번 건다. 다시 걸면 턴은 더하고 양은 새 값', () => {
    const s = newGame();
    pick(s, 'A', 'T1', 'T2');
    const all = ATK + pct(ATK, TREE.extraHit);
    expect(tiger(s).bleedAdded).toEqual({ turns: TREE.bleedTurns, amount: pct(all, TREE.bleedPct) });
    expect(s.enhance!.bleed.B).toMatchObject({ by: 'A', turns: TREE.bleedTurns });
    expect(s.enhance!.bleed.B.endless).toBeUndefined();
    pick(s, 'A', ['T3', 2]);
    const amount = pct(all, TREE.bleedPct + 2 * TREE.bleedPctStep);
    expect(tiger(s).bleedAdded).toEqual({ turns: TREE.bleedTurns, amount });
    expect(s.enhance!.bleed.B).toMatchObject({ turns: TREE.bleedTurns * 2, amount });
    s.enhance!.bleed.B.turns = ENHANCE_BLEED_MAX_TURNS - 1;
    expect(tiger(s).bleedAdded!.turns).toBe(1);
  });

  it('출혈은 보호막에 다 막히면 걸리지 않고, 도토리의 출혈 %를 새긴다', () => {
    const s = newGame();
    pick(s, 'A', 'T2');
    s.enhance!.shield!.B = 1000;
    expect(tiger(s).bleedAdded).toBeUndefined();
    expect(s.enhance!.bleed.B.turns).toBe(0);
    s.enhance!.shield!.B = 0;
    give(s, 'A', 't3b');
    const plan = tigerPlan(s, 'A', 'B');
    expect(tiger(s).bleedAdded!.turns).toBe(TREE.bleedTurns + 1);
    expect(s.enhance!.bleed.B.bonusPct).toBeGreaterThan(0);
    expect(s.enhance!.bleed.B.amount).toBeGreaterThan(pct(plan.hits[0], TREE.bleedPct));
  });

  it('T6 급소 — 타마다 굴리고 치명타는 200%', () => {
    const s = newGame();
    pick(s, 'A', 'T1', 'T6');
    const extra = pct(ATK, TREE.extraHit);
    const r = tiger(s, seq(HIT, 0.1));
    expect(r.hits!.map(h => [h.damage, !!h.crit])).toEqual([[ATK, false], [extra * TREE.critDmg / 100, true]]);
  });

  it('T10 회복 방해 — 상대의 다음 1턴. 보호막에 다 막혀도 맞은 것이다', () => {
    const s = newGame();
    pick(s, 'A', ['T10', 2]);
    s.enhance!.shield!.B = 1000;
    expect(tiger(s).healCutAdded).toEqual({ pct: 2 * TREE.healCut, turns: 1 });
    expect(s.enhance!.healCut.B).toMatchObject({ pct: 2 * TREE.healCut, turns: 1 });
  });
});

describe('특허랑이 — 희귀 카드', () => {
  const bleeding = (s: GameState, by: SideId = 'A') => { s.enhance!.bleed.B = { turns: 3, amount: 20, by }; };

  it('TR2 출혈 폭발 — 남은 출혈의 130%를 터뜨리고 비운 뒤 새 출혈이 걸린다', () => {
    const s = newGame();
    pick(s, 'A', 'T2', 'TR2');
    bleeding(s);
    const burst = pct(60, TREE.burst);
    expect(burstDamageOf(s, 'B', TREE.burst)).toBe(burst);
    const r = tiger(s);
    expect(r.procs).toEqual([{ kind: 'burst', side: 'B', amount: burst }]);
    expect(r.oppHpDelta).toBe(-ATK - burst);
    expect(s.teams.B.hp).toBe(START - ATK - burst);
    expect(s.enhance!.bleed.B).toMatchObject({ turns: TREE.bleedTurns, amount: pct(ATK, TREE.bleedPct) }); // 폭발은 새 출혈의 기준이 아니다
  });

  it('TR2 — 받는 출혈 감소는 한 번만 들고, 출혈 무효는 한 번을 쓰고 막는다', () => {
    const s = newGame();
    pick(s, 'A', 'TR2');
    give(s, 'B', 'r2d'); // 받는 출혈 −20%
    bleeding(s);
    expect(amounts(tiger(s), 'burst')).toEqual([pct(pct(60, TREE.burst), 80)]);
    bleeding(s);
    s.enhance!.acorn!.sides.B.bleedBlock = 1;
    expect(amounts(tiger(s), 'burst')).toEqual([0]);
    expect(s.enhance!.acorn!.sides.B.bleedBlock).toBe(0);
    expect(s.enhance!.bleed.B.turns).toBe(0);
  });

  it('TR1 흡혈 — 터진 출혈이 깎은 체력의 40%만큼 내가 회복한다', () => {
    const s = newGame();
    pick(s, 'A', 'TR1', 'TR2');
    bleeding(s);
    const back = pct(pct(60, TREE.burst), TREE.drain);
    expect(tiger(s).myHpDelta).toBe(back);
    expect(s.teams.A.hp).toBe(START + back);
    expect(s.teams.A.skillStats.tiger.totalHpGained).toBe(back);
  });

  it('TR1 — 가시로 쓰러진 공격자를 되살리지 않는다', () => {
    const s = newGame();
    pick(s, 'A', 'TR1', 'TR2');
    pick(s, 'B', 'RR1');
    bleeding(s);
    s.teams.A.hp = 1;
    s.enhance!.shield!.B = 1000;
    expect(tiger(s).myHpDelta).toBe(0);
    expect(s.teams.A.hp).toBe(0);
  });

  it('TR4 난도질 — 덧붙는 타가 45%', () => {
    const s = newGame();
    pick(s, 'A', 'T1', 'TR4');
    expect(tiger(s).hits!.map(h => h.damage)).toEqual([ATK, pct(ATK, TREE.extraHitWild)]);
  });

  it('TR6 광란 — 치명타마다 한 타씩, 공격마다 2회까지. 덧붙은 타도 치명이 난다', () => {
    const s = newGame();
    pick(s, 'A', 'T6', 'TR6');
    const r = tiger(s, () => 0);
    expect(r.hits).toHaveLength(1 + TREE.frenzyMax);
    expect(r.hits!.every(h => h.crit)).toBe(true);
    expect(tiger(newGameWith('T6', 'TR6'), seq(0, HIT)).hits).toHaveLength(2);
    expect(tiger(newGameWith('T6', 'TR6'), seq(HIT)).hits).toHaveLength(1);
  });
  const newGameWith = (...ids: TreeCardId[]) => { const s = newGame(); pick(s, 'A', ...ids); return s; };

  it('TR11 되갚기 — 맞은 뒤의 공격만 +50%', () => {
    const s = newGameWith('TR11');
    expect(tiger(s).oppHpDelta).toBe(-ATK);
    s.enhance!.tree.A.struck = true;
    expect(tiger(s).oppHpDelta).toBe(-pct(ATK, 100 + TREE.revenge));
  });
});

describe('특허랑이 — 전설 카드', () => {
  it('TL1 일격필살 +50%', () => {
    const s = newGame();
    pick(s, 'A', 'TL1');
    expect(tiger(s).oppHpDelta).toBe(-pct(ATK, 100 + TREE.deathblow));
  });
  it('TL2 폭풍 할퀴기 — 횟수 두 배, 한 타는 70%', () => {
    const s = newGame();
    pick(s, 'A', 'T1', 'TL2');
    const first = pct(ATK, TREE.stormHit);
    const extra = Math.round(ATK * TREE.stormHit * TREE.extraHit / 10000);
    expect(tiger(s).hits!.map(h => h.damage)).toEqual([first, extra, extra, extra]);
  });
  it('TL3 멎지 않는 상처 — endless를 새기고 양은 절반. 그것 없이 다시 걸면 지워진다', () => {
    const s = newGame();
    pick(s, 'A', 'T2', 'TL3');
    expect(tiger(s).bleedAdded!.amount).toBe(Math.round(ATK * TREE.bleedPct * TREE.endlessBleed / 10000));
    expect(s.enhance!.bleed.B.endless).toBe(true);
    delete s.enhance!.tree.A.cards.tiger.picks.TL3;
    tiger(s);
    expect('endless' in s.enhance!.bleed.B).toBe(false);
  });
});

describe('여러 타의 방어', () => {
  it('회피는 타마다 굴린다 — 피한 타만 빠지고 첫 타를 피하면 덤도 사라진다', () => {
    const s = newGame();
    pick(s, 'A', ['T1', 2], 'RR2');
    s.enhance!.evade!.B = 20;
    s.enhance!.shield!.A = 100;
    s.enhance!.tree.A.bash = true;
    const r = tiger(s, seq(MISS, HIT, MISS));
    expect(r.hits!.map(h => !!h.evaded)).toEqual([true, false, true]);
    expect(r.oppHpDelta).toBe(-pct(ATK, TREE.extraHit));
    expect(r.evaded).toBeUndefined();
    expect(r.procs).toEqual([]);
    expect(s.enhance!.tree.A.bash).toBe(false);
  });

  it('모두 피하면 아무것도 걸리지 않고, 다음 공격 −%도 쓰이지 않는다', () => {
    const s = newGame();
    pick(s, 'A', 'T1', 'T2', 'T10', 'TR2');
    s.enhance!.evade!.B = 90;
    s.enhance!.bleed.B = { turns: 3, amount: 20 };
    s.enhance!.acorn!.sides.B.ward = 30;
    const r = tiger(s, () => (ACORN_CAPS.evade - 1) / 100);
    expect(r).toMatchObject({ evaded: true, oppHpDelta: 0, procs: [] });
    expect(r.bleedAdded ?? r.healCutAdded ?? r.wardUsed).toBeUndefined();
    expect(s.enhance!.bleed.B.turns).toBe(3);
    expect(s.enhance!.acorn!.sides.B.ward).toBe(30);
    expect(s.enhance!.tree.B.struck).toBe(false);
    expect(tiger(s, () => (ACORN_CAPS.evade + 1) / 100).evaded).toBeUndefined(); // 회피의 상한
  });

  it('보호막은 앞 타부터 깎이고, 가시는 막은 타마다 돌아온다', () => {
    const s = newGame();
    pick(s, 'A', ['T1', 2]);
    pick(s, 'B', 'RR1');
    s.enhance!.shield!.B = ATK + 5;
    s.enhance!.shield!.A = 500; // 가시는 공격자의 보호막을 거치지 않는다
    const extra = pct(ATK, TREE.extraHit);
    const r = tiger(s);
    expect(r.hits!.map(h => [h.damage, h.absorbed])).toEqual([[0, ATK], [extra - 5, 5], [extra, 0]]);
    expect(r.procs.map(p => [p.kind, p.side, p.amount])).toEqual([['thorns', 'A', pct(ATK, TREE.thorns)], ['thorns', 'A', pct(5, TREE.thorns)]]);
    expect(r.shieldAbsorbed).toBe(ATK + 5);
    expect(r.myHpDelta).toBe(0);
    expect(s.teams.A.hp).toBe(START - pct(ATK, TREE.thorns) - pct(5, TREE.thorns));
    expect(s.enhance!.shield).toMatchObject({ A: 500, B: 0 });
  });

  it('가시로 공격자가 쓰러지면 남은 타를 멈춘다 — 번영전은 이어 간다', () => {
    for (const mode of ['normal', 'recovery'] as const) {
      const s = newGame(mode);
      pick(s, 'A', ['T1', 2]);
      pick(s, 'B', 'RR1');
      s.enhance!.shield!.B = 1000;
      s.teams.A.hp = 1;
      expect(tiger(s).hits).toHaveLength(mode === 'normal' ? 1 : 3);
      expect(s.teams.A.hp).toBe(0);
    }
  });

  it('상대가 쓰러지면 남은 타와 뒤의 효과를 멈춘다', () => {
    const s = newGame();
    pick(s, 'A', ['T1', 3], 'T2', 'T10');
    s.teams.B.hp = ATK + 1;
    const r = tiger(s);
    expect(r.hits!.map(h => h.hpAfter)).toEqual([1, 0]);
    expect(r.oppHpDelta).toBe(-ATK - 1);
    expect(r.bleedAdded ?? r.healCutAdded).toBeUndefined();
  });

  it('번영전은 체력 0이어도 끝까지 때리고, 깎인 양은 0이어도 출혈이 걸린다', () => {
    const s = newGame('recovery');
    pick(s, 'A', 'T1', 'T2');
    expect(s.teams.B.hp).toBe(0);
    const r = tiger(s);
    expect(r.hits).toHaveLength(2);
    expect(Object.is(r.oppHpDelta, 0)).toBe(true);
    expect(r.bleedAdded!.amount).toBe(pct(ATK + pct(ATK, TREE.extraHit), TREE.bleedPct));
  });

  it('다음 공격 −% · 처음 받는 공격 −%는 공격 전체에 들고 한 번 쓰인다', () => {
    const s = newGame();
    pick(s, 'A', 'T1');
    s.enhance!.acorn!.sides.B.ward = 50;
    const extra = pct(ATK, TREE.extraHit);
    const r = tiger(s);
    expect(r.hits!.map(h => h.damage)).toEqual([ATK / 2, Math.round(extra / 2)]);
    expect(r.wardUsed).toBe(50);
    expect(s.enhance!.acorn!.sides.B.ward).toBe(0);
    give(s, 'B', 'r3e'); // 매 턴 처음 받는 공격 −%
    const weaker = tiger(s).hits!.map(h => h.damage);
    expect(weaker[0]).toBeLessThan(ATK);
    expect(weaker[1]).toBeLessThan(extra);
    expect(tiger(s).hits!.map(h => h.damage)).toEqual([ATK, extra]);
  });

  it('추가 발동은 첫 타에 한 번(공격 전체의 %) — 치명 배수가 곱해지지 않고, 턴당 한 번이다', () => {
    const s = newGame();
    pick(s, 'A', 'T1', 'T6');
    give(s, 'A', 'd03');
    const extra = pct(ATK, TREE.extraHit);
    const r = tiger(s, seq(0, 0, HIT));
    expect(r.acornProc).toBeGreaterThan(0);
    expect(r.hits!.map(h => h.damage)).toEqual([ATK * TREE.critDmg / 100 + r.acornProc!, extra]);
    expect(tiger(s, seq(HIT, HIT)).acornProc).toBeUndefined();
  });

  it('체력이 처음 0이 되면 버티고(쓰러짐 방지) 남은 타를 마저 맞는다', () => {
    const s = newGame();
    pick(s, 'A', 'T1');
    s.enhance!.acorn!.sides.B.survive = 10;
    s.teams.B.hp = 10;
    const r = tiger(s);
    const revived = 1 + pct(START, 10);
    expect(r.rescue).toEqual([{ side: 'B', kind: 'survive', amount: revived }]);
    expect(r.hits!.map(h => h.hpAfter)).toEqual([revived, revived - pct(ATK, TREE.extraHit)]);
    expect(r.oppHpDelta).toBe(-10 - pct(ATK, TREE.extraHit));
  });

  it('도토리의 보호막 획득 감소를 건다', () => {
    const s = newGame();
    s.enhance!.acorn!.sides.A.team = { shieldCut: 25 };
    expect(tiger(s).shieldCutAdded).toEqual({ pct: 25, turns: 1 });
  });
});

describe('상표토끼 — 레벨업 카드', () => {
  it('아무것도 안 골랐으면 회복뿐이다', () => {
    const s = newGame();
    const r = rabbit(s);
    expect(r).toEqual({ myHpDelta: HEAL, oppHpDelta: 0, extraDrawsQueued: 0, procs: [] });
    expect(s.teams.A.hp).toBe(START + HEAL);
    expect(s.enhance!.shield!.A).toBe(0);
    expect(s.teams.A.skillStats.rabbit.totalHpGained).toBe(HEAL);
  });

  it('R0 기본 회복량 — 처음 값의 %. 번영전은 ×1.5', () => {
    const s = newGame();
    s.enhance!.tree.A.cards.rabbit.base = 20;
    expect(rabbit(s).myHpDelta).toBe(pct(HEAL, 120));
    expect(rabbit(newGame('recovery')).myHpDelta).toBe(HEAL * ENHANCE_WIN_BUFF.recovery.rabbit);
  });

  it('R1 보호막 · R2 강화 — 기준은 회복량이라 체력이 가득 차도 생긴다', () => {
    const s = newGame('annihilate');
    pick(s, 'A', 'R1', ['R2', 2]);
    const r = rabbit(s);
    expect(r.myHpDelta).toBe(0);
    expect(r.shieldAdded).toBe(pct(HEAL, TREE.shield + 2 * TREE.shieldStep));
  });

  it('회복 효율 감소 · 보호막 획득 감소가 따로 든다', () => {
    const s = newGame();
    pick(s, 'A', 'R1');
    s.enhance!.healCut.A = { pct: 40, turns: 1 };
    s.enhance!.shieldCut!.A = { pct: 20, turns: 1 };
    const r = rabbit(s);
    expect(r).toMatchObject({ myHpDelta: pct(HEAL, 60), healCutUsed: 40, shieldCutUsed: 20, shieldAdded: pct(pct(HEAL, TREE.shield), 80) });
  });

  it('R3 지속 회복 — 내 차례에 건 몫은 fresh. 다시 걸면 턴을 더한다', () => {
    const s = newGame();
    pick(s, 'A', 'R3');
    const tick = pct(HEAL, TREE.regen);
    expect(rabbit(s).regenAdded).toEqual({ turns: TREE.regenTurns, amount: tick });
    expect(s.enhance!.regen.A).toMatchObject({ turns: TREE.regenTurns, amount: tick, fresh: TREE.regenTurns });
    rabbit(s);
    expect(s.enhance!.regen.A.turns).toBe(TREE.regenTurns * 2);
    // 지금 차례가 아닌 사람에게 걸면 fresh가 없다
    rabbit(s, never, { to: 'B' });
    expect(s.enhance!.regen.B.fresh).toBeUndefined();
  });

  it('R7 지혈 — 내 출혈의 턴을 줄이고, 다 줄면 사라진다', () => {
    const s = newGame();
    pick(s, 'A', ['R7', 2]);
    expect(rabbit(s).cleanse).toBeUndefined();
    s.enhance!.bleed.A = { turns: 3, amount: 20, endless: true };
    expect(rabbit(s).cleanse).toEqual([{ kind: 'bleed', before: 3, after: 1 }]);
    expect(rabbit(s).cleanse).toEqual([{ kind: 'bleed', before: 1, after: 0 }]);
    expect(s.enhance!.bleed.A).toEqual({ turns: 0, amount: 0 });
  });

  it('R8 단단한 가죽 — 받는 공격 피해가 준다', () => {
    const s = newGame();
    pick(s, 'B', ['R8', 3]);
    rabbit(s, never, { side: 'B', to: 'B', opts: {} });
    expect(s.enhance!.shelter.B.guard).toBe(3 * TREE.hide);
    expect(tiger(s).oppHpDelta).toBe(-pct(ATK, 100 - 3 * TREE.hide));
  });

  it('추가 발동은 회복량에 얹힌다', () => {
    const s = newGame();
    pick(s, 'A', 'R1');
    give(s, 'A', 'd03');
    const r = rabbit(s, seq(0));
    expect(r.acornProc).toBeGreaterThan(0);
    expect(r.myHpDelta).toBe(HEAL + r.acornProc!);
    expect(r.shieldAdded).toBe(pct(HEAL + r.acornProc!, TREE.shield));
  });
});

describe('상표토끼 — 희귀 · 전설 카드', () => {
  it('RR1 가시 보호막 — 보호막이 막은 피해의 35%', () => {
    const s = newGame();
    pick(s, 'B', 'RR1');
    s.enhance!.shield!.B = 40;
    expect(amounts(tiger(s), 'thorns')).toEqual([pct(40, TREE.thorns)]);
    s.enhance!.shield!.B = 0;
    expect(amounts(tiger(s), 'thorns')).toEqual([]);
  });

  it('RR2 방패 치기 — 상표토끼 다음의 첫 공격에만 보호막의 25%. 치명 배수는 곱해지지 않는다', () => {
    const s = newGame();
    pick(s, 'A', 'RR2', 'T6');
    s.enhance!.shield!.A = 200;
    rabbit(s);
    expect(s.enhance!.tree.A.bash).toBe(true);
    const r = tiger(s, seq(0));
    expect(r.procs).toEqual([{ kind: 'bash', side: 'B', amount: 50 }]);
    expect(r.oppHpDelta).toBe(-(ATK * TREE.critDmg / 100 + 50));
    expect(tiger(s, seq(HIT)).oppHpDelta).toBe(-ATK);
  });

  it('RR5 피해 흡수 — 체력에서 실제로 빠진 공격 피해만 쌓인다(폭발 · 막은 몫은 빼고)', () => {
    const s = newGame();
    pick(s, 'B', 'RR5');
    pick(s, 'A', 'T1', 'TR2');
    rabbit(s, never, { side: 'B', to: 'B', opts: {} });
    s.enhance!.shield!.B = 10;
    s.enhance!.bleed.B = { turns: 2, amount: 10 };
    tiger(s);
    expect(s.enhance!.shelter.B).toMatchObject({ absorb: TREE.absorb, taken: ATK + pct(ATK, TREE.extraHit) - 10 });
  });

  it('RR6 생명의 샘 — 두 번 쓰면 더해진다', () => {
    const s = newGame();
    pick(s, 'A', 'RR6');
    rabbit(s);
    rabbit(s);
    expect(s.enhance!.shelter.A.spring).toBe(2 * Math.round(HEAL * TREE.spring / 100));
  });

  it('RR8 정화 — 지혈 다음에 하나를 완전히 없앤다', () => {
    const s = newGame();
    pick(s, 'A', 'R7', 'RR8');
    s.enhance!.bleed.A = { turns: 3, amount: 20 };
    s.enhance!.weak.A = { turns: 2, pct: 10 };
    expect(rabbit(s, seq(0.9)).cleanse).toEqual([{ kind: 'bleed', before: 3, after: 2 }, { kind: 'weak', before: 2, after: 0 }]);
    expect(s.enhance!.weak.A.pct).toBe(0);
  });

  it('RL1 만개 — 회복 ×1.8, 보호막은 없다', () => {
    const s = newGame();
    pick(s, 'A', 'R1', 'RL1');
    const r = rabbit(s);
    expect(r.myHpDelta).toBe(pct(HEAL, 100 + TREE.bloom));
    expect(r.shieldAdded).toBeUndefined();
  });

  it('RL2 철벽 — 회복 −30%, 보호막 비율 두 배', () => {
    const s = newGame();
    pick(s, 'A', 'R1', 'RL2');
    const heal = pct(HEAL, TREE.legendHeal);
    expect(rabbit(s)).toMatchObject({ myHpDelta: heal, shieldAdded: pct(heal, TREE.shield * TREE.fortress) });
  });

  it('RL3 불가침 — 여러 타 · 보호막이 막은 몫까지 합쳐 공격 한 번에 250까지', () => {
    const s = newGame();
    pick(s, 'B', 'RL3');
    pick(s, 'A', ['T1', 3], 'TR4');
    rabbit(s, never, { side: 'B', to: 'B', opts: {} });
    expect(s.enhance!.shelter.B.cap).toBe(TREE.hitCap);
    s.teams.A.pendingMultiplier = 3;
    s.enhance!.shield!.B = 100;
    const r = tiger(s);
    expect(r.shieldAbsorbed! - r.oppHpDelta).toBe(TREE.hitCap);
    expect(r.hits).toHaveLength(4);
    // 다음 공격은 상한을 새로 센다
    expect(-tiger(s).oppHpDelta).toBe(TREE.hitCap);
  });

  it('팀전 — 고른 카드는 쓴 사람의 것, 드는 곳은 받는 사람이다', () => {
    const s = newGame();
    pick(s, 'A', 'R1', 'R8', 'RR2');
    rabbit(s, never, { to: 'B' });
    expect(s.teams).toMatchObject({ A: { hp: START }, B: { hp: START + HEAL } });
    expect(s.enhance!.shield).toMatchObject({ A: 0, B: pct(HEAL, TREE.shield) });
    expect(s.enhance!.shelter).toMatchObject({ A: { guard: 0 }, B: { guard: TREE.hide } });
    expect([s.enhance!.tree.A.bash, s.enhance!.tree.B.bash]).toEqual([true, false]);
  });
});

describe('복제', () => {
  /** 한 번 쓰고 사라지는 것을 모두 걸어 둔 판 */
  const loaded = () => {
    const s = newGame();
    pick(s, 'A', 'RR2');
    s.enhance!.shield!.A = 200;
    s.teams.A.pendingMultiplier = 2;
    s.enhance!.halved.A = true;
    s.enhance!.acorn!.sides.A.boost = 50;
    Object.assign(s.enhance!.tree.A, { bash: true, honed: { tiger: 20, rabbit: 20 } });
    return s;
  };
  const once = (s: GameState) => {
    const { bash, honed, echo, seed } = s.enhance!.tree.A;
    return structuredClone({ bash, honed, echo, seed, amp: s.teams.A.pendingMultiplier, halved: s.enhance!.halved.A, boost: s.enhance!.acorn!.sides.A.boost });
  };
  it('특허랑이 · 상표토끼 모두 힘의 60%로 들고 아무것도 소모하지 않는다', () => {
    const s = loaded();
    const before = once(s);
    const opts = { copy: TREE.copy };
    const r = tiger(s, never, { opts, copy: true });
    expect(r.oppHpDelta).toBe(-pct(ATK, TREE.copy));
    expect(r.procs).toEqual([]);
    expect(rabbit(s, never, { opts, copy: true }).myHpDelta).toBe(pct(HEAL, TREE.copy));
    expect(once(s)).toEqual(before);
  });
  it('방패 치기를 새로 걸지도 않는다', () => {
    const s = newGame();
    pick(s, 'A', 'RR2');
    rabbit(s, never, { opts: { copy: TREE.copy }, copy: true });
    expect(s.enhance!.tree.A.bash).toBe(false);
  });
  it('고른 기술은 기술 강화를 쓰고 지운다', () => {
    const s = loaded();
    applyEnhanceSkill(s, 'A', 'tiger', 'B', never);
    applyEnhanceSkill(s, 'A', 'rabbit', undefined, never);
    expect(s.enhance!.tree.A.honed).toEqual({});
  });
});

describe('미리보기(estimateAttack)와 실제 결과', () => {
  it('확률이 없는 무작위 구성 200가지에서 체력 · 보호막이 같고 rng를 부르지 않는다', () => {
    // 정해진 씨앗의 난수(mulberry32) — 구성을 고르는 데만 쓴다
    let seed = 20261231;
    const rnd = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (n: number) => Math.floor(rnd() * n);
    const some = <T>(xs: readonly T[], p = 0.4) => xs.filter(() => rnd() < p);
    const seen = { shield: 0, burst: 0, down: 0, copy: 0, capped: 0 };
    for (let n = 0; n < 200; n++) {
      const s = newGame((['normal', 'annihilate', 'recovery'] as const)[int(3)]);
      const enh = s.enhance!;
      pick(s, 'A', ...some<TreeCardId>(['T2', 'TR1', 'TR2', 'TR4', 'TR6', 'TR11', 'TL1', 'TL2', 'TL3', 'RR2']), ['T1', int(4)], ['T3', int(4)], ['T10', int(4)]);
      if (rnd() < 0.4) pick(s, 'B', 'RR1');
      s.teams.A.exp.tiger = int(8) * THRESHOLDS.tiger;
      enh.tree.A.cards.tiger.base = int(20) * 10;
      Object.assign(enh.tree.A, { struck: rnd() < 0.5, bash: rnd() < 0.5, honed: rnd() < 0.5 ? { tiger: 20 } : {} });
      s.teams.A.hp = 100000; // 가시로 공격자가 먼저 쓰러지는 일은 미리보기가 세지 않는다
      s.teams.A.pendingMultiplier = 1 + int(21) / 10;
      s.teams.B.hp = rnd() < 0.3 ? int(200) : int(1801);
      enh.shield = { A: int(400), B: rnd() < 0.5 ? int(500) : 0 };
      if (rnd() < 0.5) enh.bleed.B = { turns: 1 + int(6), amount: int(90), by: 'A' };
      enh.vuln.B = { turns: int(2), pct: int(60), by: 'A' };
      enh.weak.A = { turns: int(2), pct: int(50) };
      enh.halved.A = rnd() < 0.2;
      Object.assign(enh.shelter.B, { guard: int(4) * TREE.hide, cap: rnd() < 0.3 ? TREE.hitCap : 0, absorb: TREE.absorb });
      for (const id of some(['t2e', 't3e', 't4d', 't3b'], 0.25)) give(s, 'A', id);
      for (const id of some(['r2d', 'r3d', 'r3e', 'r4b', 'd11', 'd12'], 0.25)) give(s, 'B', id);
      if (rnd() < 0.3) enh.acorn!.sides.B.ward = 10 + int(40);
      if (rnd() < 0.1) enh.acorn!.sides.B.bleedBlock = 1;
      if (rnd() < 0.3) enh.acorn!.sides.A.boost = int(60);

      const copy = rnd() < 0.3 ? { copy: TREE.copy } : undefined;
      const before = s.teams.B.hp;
      const guess = estimateAttack(s, 'A', 'B', copy);
      const r = copy
        ? tiger(s, never, { opts: copy, copy: true })
        : (applyEnhanceSkill(s, 'A', 'tiger', 'B', never)[0] as Extract<GameEvent, { type: 'skillApplied' }>);
      expect({ n, hp: s.teams.B.hp, absorbed: r.shieldAbsorbed ?? 0 }).toEqual({ n, hp: guess.hpAfter, absorbed: guess.absorbed });
      expect(r.oppHpDelta).toBe(s.teams.B.hp - before);
      expect(r.hits!.reduce((sum, h) => sum + h.damage, 0) + (r.procs!.find(p => p.kind === 'burst')?.amount ?? 0) + r.oppHpDelta).toBe(0);
      if (guess.absorbed > 0) seen.shield++;
      if (guess.burst > 0) seen.burst++;
      if (guess.hpAfter === 0 && before > 0) seen.down++;
      if (copy) seen.copy++;
      if (guess.absorbed + guess.landed === TREE.hitCap) seen.capped++;
    }
    // 한쪽으로 쏠린 구성이 아니었는지
    for (const v of Object.values(seen)) expect(v).toBeGreaterThan(10);
  });

  it('회복도 계획 그대로다 — 승격 · 증폭까지', () => {
    const s = newGame();
    s.teams.A.exp.rabbit = 70;
    s.teams.A.pendingMultiplier = 1.8;
    const { heal } = rabbitPlan(s, 'A');
    expect(rabbit(s).myHpDelta).toBe(heal);
  });
});
