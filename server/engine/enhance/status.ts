import { capHeal, enhanceHealAfterCut, enhanceHealCutOf } from 'shared';
import type { BadStatus, EnhanceHealCut, GameState, SideId } from 'shared';
import { emptyShelter } from 'shared';
import type { RNG } from '../places';

// 편마다 걸린 지속 상태를 다루는 한 곳. ⚠️ 새 상태를 만들면 여기(비우기 · 턴 세기 · 정화)와 shared/enhance.ts의 cloneEnhanceStatus에 함께 넣는다.

/** 모든 편의 지금 체력 */
export function hpSnapshot(state: GameState): Record<SideId, number> {
  return Object.fromEntries(Object.keys(state.teams).map(s => [s, state.teams[s].hp]));
}

/** 이 사람의 지속 상태를 모두 비운다 — 판을 시작할 때 · 강화전 팀전에서 쓰러지거나 채웠을 때 */
export function resetStatus(state: GameState, side: SideId): void {
  const enh = state.enhance!;
  enh.bleed[side] = { turns: 0, amount: 0 };
  enh.regen[side] = { turns: 0, amount: 0 };
  for (const k of ['weak', 'vuln', 'worsen', 'healCut'] as const) enh[k][side] = { turns: 0, pct: 0 };
  (enh.shieldCut ??= {})[side] = { turns: 0, pct: 0 };
  (enh.evade ??= {})[side] = 0;
  (enh.shield ??= {})[side] = 0;
  enh.halved[side] = false;
  enh.shelter[side] = emptyShelter();
}

/** 비율로 드는 나쁜 효과를 건다 — 이미 걸려 있으면 큰 쪽 · 긴 쪽 */
export function addPct(map: Record<SideId, EnhanceHealCut>, side: SideId, pct: number, turns: number, by?: SideId): { pct: number; turns: number } {
  const had = map[side];
  const live = had && had.turns > 0;
  map[side] = { pct: Math.max(live ? had.pct : 0, pct), turns: Math.max(live ? had.turns : 0, turns), ...(by ? { by } : {}) };
  return { pct: map[side].pct, turns: map[side].turns };
}

function tickPct(c: EnhanceHealCut | undefined): void {
  if (!c || c.turns <= 0) return;
  c.turns -= 1;
  if (c.turns === 0) c.pct = 0;
}
/** 차례가 끝난 사람의 상태를 한 턴씩 줄인다(출혈 · 지속 회복이 든 **뒤**). 빈틈만 건 사람의 차례로 센다 */
export function endTurnStatus(state: GameState, side: SideId): void {
  const enh = state.enhance!;
  for (const k of ['weak', 'worsen', 'healCut'] as const) tickPct(enh[k][side]);
  tickPct(enh.shieldCut?.[side]);
  for (const s of Object.keys(enh.vuln)) {
    const v = enh.vuln[s];
    // 건 사람이 판에서 빠졌으면 걸린 사람의 차례로 센다
    if ((v.by !== undefined && !state.teams[v.by]?.finish ? v.by : s) === side) tickPct(v);
  }
}

/** 지금 걸려 있는 나쁜 효과들 */
export function badOf(state: GameState, side: SideId): BadStatus[] {
  const enh = state.enhance!;
  const out: BadStatus[] = [];
  if ((enh.bleed[side]?.turns ?? 0) > 0) out.push('bleed');
  for (const k of ['weak', 'vuln', 'worsen', 'healCut'] as const) if ((enh[k][side]?.turns ?? 0) > 0) out.push(k);
  if ((enh.shieldCut?.[side]?.turns ?? 0) > 0) out.push('shieldCut');
  if (enh.halved[side]) out.push('halved');
  return out;
}
/** 나쁜 효과 하나의 남은 턴을 by만큼 줄인다(Infinity = 없앤다) */
export function reduceBad(state: GameState, side: SideId, kind: BadStatus, by: number): { kind: BadStatus; before: number; after: number } {
  const enh = state.enhance!;
  if (kind === 'halved') {
    enh.halved[side] = false;
    return { kind, before: 1, after: 0 };
  }
  if (kind === 'bleed') {
    const b = enh.bleed[side];
    const before = b.turns;
    b.turns = Math.max(0, before - by);
    b.fresh = Math.min(b.fresh ?? 0, b.turns);
    if (b.turns === 0) enh.bleed[side] = { turns: 0, amount: 0 };
    return { kind, before, after: b.turns };
  }
  const c = kind === 'shieldCut' ? enh.shieldCut![side] : enh[kind][side];
  const before = c.turns;
  c.turns = Math.max(0, before - by);
  if (c.turns === 0) c.pct = 0;
  return { kind, before, after: c.turns };
}
/** 걸려 있는 나쁜 효과 가운데 무작위 하나를 by턴 줄인다(걸린 것이 없으면 null) */
export function cleanseOne(state: GameState, side: SideId, by: number, rng: RNG, only?: BadStatus): { kind: BadStatus; before: number; after: number } | null {
  const bad = badOf(state, side).filter(k => !only || k === only);
  return bad.length === 0 ? null : reduceBad(state, side, bad[Math.floor(rng() * bad.length)], by);
}

/** 체력을 올린다 — 회복 효율 감소 → 섬멸전 상한. 실제로 오른 양 */
export function healSide(state: GameState, side: SideId, amount: number): number {
  const team = state.teams[side];
  const up = capHeal(state, team.hp, enhanceHealAfterCut(amount, enhanceHealCutOf(state, side)));
  team.hp += up;
  return up;
}
