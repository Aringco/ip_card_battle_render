import { ENHANCE_SETTINGS, TREE, acornStats, emptyAcornSide, enhanceCooldownOf, sheepPlan, treeExpPct } from 'shared';
import type { Animal, GameEvent, GameState, SideId, TreeCardId } from 'shared';
import { castMermaid } from '../engine/enhance/mermaid';
import { castSheep } from '../engine/enhance/sheep';
import type { Cast } from '../engine/enhance/cast';
import { syncGrowth } from '../engine/growth';
import { applyEnhanceSkill } from '../engine/skills';
import { initEnhanceGame } from '../engine/turnManager';

// 스킬 트리 — 디자인어(증폭 · 감소)와 실용신양(성장)의 효과. 레벨업 처리(growth.ts)는 바꿔 끼우고 넘기는 값만 본다.
jest.mock('../engine/growth', () => ({ ...jest.requireActual('../engine/growth'), syncGrowth: jest.fn(() => []) }));
const sync = syncGrowth as jest.MockedFunction<typeof syncGrowth>;
beforeEach(() => sync.mockReset().mockReturnValue([]));

type Applied = Extract<GameEvent, { type: 'skillApplied' }>;
const PICK_OF: Record<string, Animal> = { T: 'tiger', R: 'rabbit', M: 'mermaid', S: 'sheep' };
function game(picks: Partial<Record<TreeCardId, number>> = {}, side: SideId = 'A'): GameState {
  const state = initEnhanceGame(['a'], ['b'], () => 0, { ...ENHANCE_SETTINGS, firstTeam: 'A', secondComp: 'off', festivalTurn: 999, cardUnlock: 'start' });
  for (const [id, n] of Object.entries(picks)) state.enhance!.tree[side].cards[PICK_OF[id[0]]].picks[id as TreeCardId] = n;
  return state;
}
/** 정해 둔 값만 차례로 내준다 — 더 부르면 터진다(확률이 0이면 굴리지 않는지도 이것으로 본다) */
const seq = (...vals: number[]) => jest.fn(() => {
  if (vals.length === 0) throw new Error('rng를 더 불렀다');
  return vals.shift()!;
});
const cast = (state: GameState, rng = seq(), more: Partial<Cast> = {}): Cast => ({ state, side: 'A', to: 'A', target: 'B', rng, opts: {}, copy: false, after: [], ...more });
const amp = (state: GameState, side: SideId = 'A') => state.teams[side].pendingMultiplier;
/** 무작위로 뽑는 첫 카드 — 실용신양 · 상표토끼 · 디자인어 · 특허랑이 */
const FIRST = { sheep: 0, rabbit: 0.25, mermaid: 0.5, tiger: 0.75 };

describe('🧜‍♀️ 디자인어', () => {
  it('기본 — 증폭 +40%가 쌓이고 +200%에서 멈춘다. 상대에게 드는 것이 없으면 아무것도 굴리지 않는다', () => {
    const state = game();
    state.enhance!.evade!.B = 40;
    const rng = seq();
    expect(castMermaid(cast(state, rng))).toEqual({ myHpDelta: 0, oppHpDelta: 0, extraDrawsQueued: 0, procs: [] });
    expect(amp(state)).toBe(1.4);
    for (let i = 0; i < 8; i++) castMermaid(cast(state, rng));
    expect(amp(state)).toBe(3);
    expect(rng).not.toHaveBeenCalled();
  });
  it('기본 증폭 증가(M0) · 실버 승격 · 기술 강화 — 처음 값에 견줘 더하고, 기술 강화는 쓰면 지워진다', () => {
    const state = game();
    state.enhance!.tree.A.cards.mermaid.base = 25;
    castMermaid(cast(state));
    expect(amp(state)).toBe(1.5);
    state.teams.A.exp.mermaid = 40; // Lv.3 = 실버 +50%
    state.teams.A.pendingMultiplier = 1;
    state.enhance!.tree.A.honed.mermaid = 20;
    castMermaid(cast(state));
    expect(amp(state)).toBe(1.84); // 40 × 1.75 × 1.2
    expect(state.enhance!.tree.A.honed.mermaid).toBeUndefined();
  });
  it('걸작(ML1) — 상한이 +300%이고 약화가 들지 않는다', () => {
    const state = game({ ML1: 1, M1: 1 });
    for (let i = 0; i < 9; i++) expect(castMermaid(cast(state)).procs).toEqual([]);
    expect(amp(state)).toBe(4);
    expect(state.enhance!.weak.B.turns).toBe(0);
  });
  it('약화(M1 · M2) · 빈틈(M4) · 약점 확대(MR6) — 약화 · 약점 확대 1턴, 빈틈은 건 사람 차례로 2턴', () => {
    const state = game({ M1: 1, M2: 2, M4: 2, MR6: 1 });
    const r = castMermaid(cast(state));
    expect(state.enhance!.weak.B).toEqual({ turns: 1, pct: 20 });
    expect(state.enhance!.vuln.B).toEqual({ turns: 2, pct: 16, by: 'A' });
    expect(state.enhance!.worsen.B).toEqual({ turns: 1, pct: TREE.worsen });
    expect(r.procs).toEqual([
      { kind: 'weak', side: 'B', amount: 20 }, { kind: 'vuln', side: 'B', amount: 16 }, { kind: 'worsen', side: 'B', amount: 30 },
    ]);
  });
  it('증폭 훔치기(MR3) → 배율 깎기(M5) — 절반을 가져오고 남은 것의 절반을 깎는다', () => {
    const state = game({ M5: 1, MR3: 1 });
    state.teams.B.pendingMultiplier = 1.8;
    const r = castMermaid(cast(state));
    expect([amp(state), amp(state, 'B'), r.oppMultiplierCut]).toEqual([1.8, 1.2, 60]);
    expect(r.procs).toEqual([{ kind: 'steal', side: 'B', amount: 40 }, { kind: 'cut', side: 'B', amount: 20 }]);
  });
  it('배율 깎기(M5)만 · 상대가 쌓아 둔 증폭이 없으면 아무 일도 없다', () => {
    const state = game({ M5: 1 });
    expect(castMermaid(cast(state))).toMatchObject({ procs: [] });
    state.teams.B.pendingMultiplier = 2;
    expect(castMermaid(cast(state))).toMatchObject({ oppMultiplierCut: 50, procs: [{ kind: 'cut', amount: 50 }] });
    expect(amp(state, 'B')).toBe(1.5);
  });
  it('훔친 증폭도 내 상한에서 멈춘다 — 상대에게서는 그대로 빠진다', () => {
    const state = game({ MR3: 1 });
    state.teams.A.pendingMultiplier = 2.9;
    state.teams.B.pendingMultiplier = 3;
    castMermaid(cast(state));
    expect([amp(state), amp(state, 'B')]).toEqual([3, 2]);
  });
  it('효과 반감(ML3)', () => {
    const state = game({ ML3: 1 });
    expect(castMermaid(cast(state)).procs).toEqual([{ kind: 'halve', side: 'B' }]);
    expect(state.enhance!.halved.B).toBe(true);
  });
  it('회피 — 한 번 굴려 피하면 상대에게 거는 것이 모두 안 들고 증폭은 든다. 도토리 회피와 합쳐 40%까지', () => {
    const state = game({ M1: 1, M4: 1, MR5: 1, ML3: 1 });
    state.enhance!.evade!.B = 90;
    const dodged = seq(0.399);
    expect(castMermaid(cast(state, dodged))).toMatchObject({ evaded: true, procs: [] });
    expect(dodged).toHaveBeenCalledTimes(1);
    expect([amp(state), state.enhance!.halved.B, state.enhance!.weak.B.turns]).toEqual([1.4, false, 0]);
    expect(castMermaid(cast(state, seq(0.4))).evaded).toBeUndefined();
    expect(state.enhance!.halved.B).toBe(true);
  });
  it('복제할 특허랑이 때문에만 상대가 필요하면 디자인어는 회피를 굴리지 않는다', () => {
    const state = game({ MR1: 1 });
    state.enhance!.tree.A.last = 'tiger';
    state.enhance!.evade!.B = 40;
    expect(castMermaid(cast(state)).evaded).toBeUndefined();
  });
  it('상대가 없으면(적이 모두 쉰다) 증폭만 든다', () => {
    const state = game({ M1: 1, MR5: 1 });
    expect(castMermaid(cast(state, seq(), { target: undefined })).procs).toEqual([]);
    expect(amp(state)).toBe(1.4);
  });
  it('봉인(MR5) — 고른 카드 → 지금 쓸 수 있는 최고 레벨 → 열린 카드의 최고 레벨. 잠긴 카드는 못 고른다', () => {
    const sealed = (edit: (s: GameState) => void, seal?: Animal) => {
      const state = game({ MR5: 1 });
      state.teams.B.exp = { sheep: 0, rabbit: 30, mermaid: 40, tiger: 80 };
      edit(state);
      const before = { ...state.enhance!.cooldowns.B };
      const p = castMermaid(cast(state, seq(), { seal })).procs[0];
      if (p) expect(state.enhance!.cooldowns.B[p.animal!]).toBe(before[p.animal!] + 1);
      return p?.animal;
    };
    const cards = (s: GameState) => s.enhance!.tree.B.cards;
    expect(sealed(() => {}, 'rabbit')).toBe('rabbit');
    expect(sealed(() => {})).toBe('tiger');
    expect(sealed(s => { s.enhance!.cooldowns.B.tiger = 2; })).toBe('rabbit');
    expect(sealed(s => { s.enhance!.cooldowns.B = { sheep: 1, rabbit: 1, mermaid: 1, tiger: 2 }; })).toBe('tiger');
    expect(sealed(s => { cards(s).sheep.opened = false; }, 'sheep')).toBe('tiger'); // Lv.1이고 열린 적이 없다
    expect(sealed(s => { s.teams.B.exp = { sheep: 0, rabbit: 0, mermaid: 0, tiger: 0 }; for (const c of Object.values(cards(s))) c.opened = false; })).toBeUndefined();
  });
  it('여운(M7) · 겹무늬(MR4) — 증폭을 쓴 뒤 20% · 40% · 절반이 남고, 겹무늬는 한 번뿐이다', () => {
    const left = (picks: Partial<Record<TreeCardId, number>>) => {
      const state = game(picks);
      applyEnhanceSkill(state, 'A', 'mermaid', 'B', seq());
      state.teams.A.pendingMultiplier = 2;
      const [e] = applyEnhanceSkill(state, 'A', 'sheep', 'B', seq(0)) as Applied[];
      const first = amp(state);
      expect(e.multiplierUsed).toBe(2);
      expect(e.procs!.filter(p => p.kind === 'linger').map(p => p.amount)).toEqual(first > 1 ? [Math.round((first - 1) * 100)] : []);
      applyEnhanceSkill(state, 'A', 'sheep', 'B', seq(0));
      return [first, amp(state)];
    };
    expect(left({})).toEqual([1, 1]);
    expect(left({ M7: 1 })).toEqual([1.2, 1.04]);
    expect(left({ M7: 2 })).toEqual([1.4, 1.16]);
    expect(left({ MR4: 1 })).toEqual([1.5, 1]);
  });
  it('아군에게 — 증폭과 겹무늬는 받은 사람에게, 훔친 증폭은 쓴 사람에게', () => {
    const state = game({ MR4: 1, MR3: 1 });
    state.teams.C = structuredClone(state.teams.A);
    state.enhance!.tree.C = structuredClone(state.enhance!.tree.A);
    state.teams.B.pendingMultiplier = 2;
    castMermaid(cast(state, seq(), { to: 'C' }));
    expect([amp(state, 'C'), amp(state), amp(state, 'B')]).toEqual([1.4, 1.5, 1.5]);
    expect([state.enhance!.tree.C.echo, state.enhance!.tree.A.echo]).toEqual([true, false]);
  });
  it.each([['MR1', 60, 2, 3], ['ML5', 100, 3, 5]] as const)('복제(%s) — 실용신양을 %i%%로 따라 하고 쿨타임 · 증폭 · 씨앗을 건드리지 않는다', (id, pct, draws, exp) => {
    const state = game({ [id]: 1, SR9: 1 });
    const tree = state.enhance!.tree.A;
    tree.last = 'sheep';
    tree.seed = 3;
    tree.honed.sheep = 40;
    const grown: GameEvent = { type: 'growth', team: 'A', animal: 'tiger', level: 2, kind: 'level' };
    sync.mockReturnValueOnce([]).mockReturnValue([grown]);
    const events = applyEnhanceSkill(state, 'A', 'mermaid', 'B', seq(FIRST.tiger)) as Applied[];
    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({ animal: 'mermaid', multiplierAfter: 1.4 });
    expect(events[1]).toMatchObject({ animal: 'sheep', copy: pct, extraDrawsQueued: draws, expGains: [{ animal: 'tiger', amount: exp }] });
    expect(events[2]).toBe(grown);
    expect([amp(state), tree.seed, tree.honed.sheep, tree.last, state.enhance!.cooldowns.A.sheep, state.teams.A.pendingExtraDraws]).toEqual([1.4, 3, 40, 'sheep', 0, draws]);
    expect(state.teams.A.skillStats.sheep).toMatchObject({ count: 0, totalExtraDraws: draws });
  });
  it('완벽한 복제(ML5)의 대가 — 쿨타임 +1', () => {
    expect(enhanceCooldownOf(game({ ML5: 1 }), 'A', 'mermaid')).toBe(enhanceCooldownOf(game(), 'A', 'mermaid') + 1);
  });
});

describe('🐑 실용신양', () => {
  const gains = (state: GameState, rng: jest.Mock<number, []>) => {
    const before = { ...state.teams.A.exp };
    const r = castSheep(cast(state, rng));
    for (const a of Object.keys(before) as Animal[]) {
      expect(state.teams.A.exp[a] - before[a]).toBe(r.expGains!.filter(g => g.animal === a).reduce((n, g) => n + g.amount, 0));
    }
    return Object.fromEntries(r.expGains!.map(g => [g.animal, g.amount]));
  };
  it('기본 — 추가 뽑기 3장(쌓인다) · 무작위 카드 하나에 경험치 5. 굴리는 것은 그 카드 하나뿐이다', () => {
    const state = game();
    state.teams.A.pendingExtraDraws = 2;
    state.enhance!.cooldowns.A.tiger = 2;
    const c = cast(state, seq(FIRST.tiger));
    expect(castSheep(c)).toEqual({ myHpDelta: 0, oppHpDelta: 0, extraDrawsQueued: 3, procs: [], expGains: [{ animal: 'tiger', amount: 5 }] });
    expect(state.teams.A).toMatchObject({ pendingExtraDraws: 5, exp: { sheep: 0, rabbit: 0, mermaid: 0, tiger: 5 } });
    expect(state.teams.A.skillStats.sheep.totalExtraDraws).toBe(3);
    expect(sync).toHaveBeenCalledWith(state, c.rng, { side: 'A', hone: 0, wide: false });
  });
  it('기본 성장량 증가(S0) · 증폭이 추가 뽑기와 경험치에 함께 든다', () => {
    const state = game();
    state.enhance!.tree.A.cards.sheep.base = 70;
    state.teams.A.pendingMultiplier = 2;
    expect(castSheep(cast(state, seq(0)))).toMatchObject({ extraDrawsQueued: 10, expGains: [{ animal: 'sheep', amount: 17 }] });
  });
  it('경험치 배율(S1) — 짝으로 얻는 경험치 %이고 실용신양 자신은 그대로다', () => {
    const state = game({ S1: 3 });
    expect(treeExpPct(state, 'A')).toBe(30);
    expect(gains(state, seq(0))).toEqual({ sheep: 5 });
  });
  it('함께 연구(S2) — 단계만큼 다른 카드가 절반(반올림)', () => {
    expect(gains(game({ S2: 1 }), seq(FIRST.tiger, 0))).toEqual({ tiger: 5, sheep: 3 });
    expect(gains(game({ S2: 2 }), seq(0, 0, 0))).toEqual({ sheep: 5, rabbit: 3, mermaid: 3 });
  });
  it('모두 함께(SR2) — 받지 못한 나머지가 30%, 함께 연구와 겹치지 않는다', () => {
    expect(gains(game({ SR2: 1 }), seq(0))).toEqual({ sheep: 5, rabbit: 2, mermaid: 2, tiger: 2 });
    expect(gains(game({ SR2: 1, S2: 1 }), seq(0, 0))).toEqual({ sheep: 5, rabbit: 3, mermaid: 2, tiger: 2 });
  });
  it('뒤처진 카드 돕기(S4) — 나눠 주기 전 레벨이 가장 낮은 카드(동률이면 모두)', () => {
    const state = game({ S4: 2, SR2: 1 });
    state.teams.A.exp = { sheep: 10, rabbit: 9, mermaid: 0, tiger: 20 };
    expect(gains(state, seq(FIRST.rabbit))).toEqual({ rabbit: 10, sheep: 2, mermaid: 3, tiger: 2 });
  });
  it('기술 강화(S5) · 넓은 안목(SR3) — syncGrowth에 넘기고, 오른 카드를 procs에 싣는다', () => {
    const state = game({ S5: 2, SR3: 1 });
    state.enhance!.tree.A.honed.sheep = 100; // 이번에 쓰인다: 3 × 2
    const up: GameEvent = { type: 'growth', team: 'A', animal: 'sheep', level: 2, kind: 'level' };
    sync.mockImplementation((s) => {
      expect(s.teams.A.exp.sheep).toBe(10); // 경험치를 더한 뒤에 부른다
      s.enhance!.tree.A.honed.sheep = 40;
      return [up, { ...up, team: 'B' }, { ...up, animal: 'tiger', kind: 'token' }];
    });
    const c = cast(state, seq(0));
    expect(castSheep(c)).toMatchObject({ extraDrawsQueued: 6, procs: [{ kind: 'hone', side: 'A', amount: 40, animal: 'sheep' }] });
    expect(sync.mock.calls[0][2]).toEqual({ side: 'A', hone: 40, wide: true });
    expect(c.after).toHaveLength(3);
    expect(state.enhance!.tree.A.honed.sheep).toBe(40); // 방금 새로 적힌 것은 남는다
  });
  it('정비(S7) — 25%마다 쿨타임이 남은 다른 카드 하나 −1. 걸린 것이 없으면 굴리지 않는다', () => {
    const state = game({ S7: 1 });
    castSheep(cast(state, seq(0)));
    state.enhance!.cooldowns.A = { sheep: 3, rabbit: 2, mermaid: 0, tiger: 1 };
    expect(castSheep(cast(state, seq(0, 0.25))).cooldownCuts).toBeUndefined();
    expect(castSheep(cast(state, seq(0, 0.249, 0.99))).cooldownCuts).toEqual([{ animal: 'tiger', before: 1, after: 0 }]);
    expect(state.enhance!.cooldowns.A).toEqual({ sheep: 3, rabbit: 2, mermaid: 0, tiger: 0 });
  });
  it('우선 심사(SR5) · 총정비(SL3) — 가장 긴 것부터 없애고, 정비는 남은 카드에 든다', () => {
    const run = (picks: Partial<Record<TreeCardId, number>>, rng: jest.Mock<number, []>) => {
      const state = game(picks);
      state.enhance!.cooldowns.A = { sheep: 5, rabbit: 1, mermaid: 3, tiger: 2 };
      const cuts = castSheep(cast(state, rng)).cooldownCuts!.map(x => `${x.animal} ${x.before}>${x.after}`);
      expect(state.enhance!.cooldowns.A.sheep).toBe(5);
      return cuts;
    };
    expect(run({ SR5: 1 }, seq(0))).toEqual(['mermaid 3>0']);
    expect(run({ SL3: 1 }, seq(0))).toEqual(['mermaid 3>0', 'tiger 2>0']);
    expect(run({ SL3: 1, S7: 1 }, seq(0, 0, 0))).toEqual(['mermaid 3>0', 'tiger 2>0', 'rabbit 1>0']);
    expect(run({ SL3: 1, SR5: 1, S7: 3 }, seq(0))).toEqual(['mermaid 3>0', 'tiger 2>0', 'rabbit 1>0']);
  });
  it('따라잡기(SR7) — 카드 레벨 합이 더 높은 상대가 있으면 성장량 +50%', () => {
    const state = game({ SR7: 1 });
    expect(castSheep(cast(state, seq(0))).extraDrawsQueued).toBe(3);
    state.teams.B.exp.tiger = 60;
    expect(castSheep(cast(state, seq(0)))).toMatchObject({ extraDrawsQueued: 5, expGains: [{ amount: 8 }] });
  });
  it('씨앗 묻기(SR9) — 쌓인 만큼 +30%씩 들고 쓰면 0이 된다', () => {
    const state = game({ SR9: 1 });
    state.enhance!.tree.A.seed = 3;
    expect(castSheep(cast(state, seq(0)))).toMatchObject({ extraDrawsQueued: 6, expGains: [{ amount: 10 }] });
    expect(state.enhance!.tree.A.seed).toBe(0);
  });
  it('천재 발명가(SL2) — 대가로 성장량 −30%', () => {
    expect(castSheep(cast(game({ SL2: 1 }), seq(0)))).toMatchObject({ extraDrawsQueued: 2, expGains: [{ amount: 4 }] });
  });
  it('대풍작(SL4) — 추가 뽑기만 두 배, 쿨타임 +1', () => {
    const state = game({ SL4: 1 });
    expect(castSheep(cast(state, seq(0)))).toMatchObject({ extraDrawsQueued: 6, expGains: [{ amount: 5 }] });
    expect(enhanceCooldownOf(state, 'A', 'sheep')).toBe(enhanceCooldownOf(game(), 'A', 'sheep') + 1);
  });
  it('경험치는 반올림해도 최소 1이다', () => {
    const state = game({ SR2: 1 });
    castSheep(cast(state, seq(0), { opts: { copy: 10 }, copy: true })).expGains!.forEach(g => expect(g.amount).toBe(1));
  });
  it('도토리의 추가 발동은 장수에만 든다', () => {
    const state = game();
    state.enhance!.acorn = { festivals: 0, offer: null, sides: { A: { ...emptyAcornSide(), owned: [{ id: 'm4d', tier: 4, turn: 1 }] }, B: emptyAcornSide() } };
    expect(sheepPlan(state, 'A').draws).toBe(3);
    const extra = Math.round((3 * acornStats(state, 'A').procAmt) / 100);
    expect(extra).toBeGreaterThan(0);
    const r = castSheep(cast(state, seq(0, 0)));
    expect(r).toMatchObject({ acornProc: extra, extraDrawsQueued: 3 + extra, expGains: [{ amount: 5 }] });
  });
  it('아군에게 — 뽑기 · 경험치 · 쿨타임은 받은 사람의 것이고 씨앗은 쓴 사람의 것이다', () => {
    const state = game({ SR5: 1, SR9: 1 });
    state.enhance!.tree.A.seed = 1;
    state.enhance!.tree.B.seed = 2;
    state.enhance!.cooldowns = { A: { sheep: 0, rabbit: 0, mermaid: 0, tiger: 2 }, B: { sheep: 0, rabbit: 0, mermaid: 2, tiger: 0 } };
    castSheep(cast(state, seq(FIRST.tiger), { to: 'B' }));
    expect(state.teams.B).toMatchObject({ pendingExtraDraws: 4, exp: { tiger: 7 } });
    expect(state.teams.A).toMatchObject({ pendingExtraDraws: 0, exp: { tiger: 0 } });
    expect([state.enhance!.tree.A.seed, state.enhance!.tree.B.seed, state.enhance!.cooldowns.A.tiger, state.enhance!.cooldowns.B.mermaid]).toEqual([0, 2, 2, 0]);
    expect(sync.mock.calls[0][2]).toMatchObject({ side: 'B' });
  });
});
