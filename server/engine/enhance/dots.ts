import { ENHANCE_BLEED_MAX_TURNS, ENHANCE_REGEN_MAX_TURNS, acornStats, bleedTickOf } from 'shared';
import type { EnhanceDot, GameState, RabbitPlan, SideId, TigerPlan } from 'shared';

// 차례가 끝날 때마다 드는 두 가지 — 출혈 · 지속 회복을 거는 곳(드는 것은 turnManager의 tickEnhanceStatus).

/** 턴은 더하고(상한 cap) 한 턴의 양은 새로 건 값으로 바꾼다. 바뀐 것이 없으면 undefined */
function addDot(state: GameState, side: SideId, d: EnhanceDot, turns: number, cap: number, amount: number): { turns: number; amount: number } | undefined {
  const added = Math.max(0, Math.min(turns, cap - d.turns));
  d.turns += added;
  // 자기 차례에 스스로 건 몫은 이번 차례 끝에 들지 않는다 — "발동 턴의 다음 턴부터"
  if (added > 0 && side === state.activeTeam) d.fresh = (d.fresh ?? 0) + added;
  if (d.turns <= 0 || (added === 0 && d.amount === amount)) return undefined;
  d.amount = amount;
  return { turns: added, amount };
}

/** by가 side에게 출혈을 건다. landed = 이 공격에서 보호막을 지나 체력으로 간 피해의 합 */
export function addBleed(state: GameState, side: SideId, by: SideId, landed: number, plan: NonNullable<TigerPlan['bleed']>): { turns: number; amount: number } | undefined {
  const d = (state.enhance!.bleed[side] ??= { turns: 0, amount: 0 });
  const mine = acornStats(state, by);
  // 도토리 — 건 쪽의 출혈 % · 고정 피해를 그 출혈에 새긴다(다시 걸리면 큰 쪽)
  d.bonusPct = Math.max(d.turns > 0 ? (d.bonusPct ?? 0) : 0, mine.bleed);
  d.flat = Math.max(d.turns > 0 ? (d.flat ?? 0) : 0, mine.bleedFlat);
  d.by = by;
  if (plan.endless) d.endless = true;
  else delete d.endless;
  return addDot(state, side, d, plan.turns, ENHANCE_BLEED_MAX_TURNS, bleedTickOf(landed, plan.pct, d.bonusPct, d.flat));
}

/** side에게 지속 회복을 건다. owner = 상표토끼를 쓴 사람(도토리의 최대 턴) */
export function addRegen(state: GameState, side: SideId, owner: SideId, plan: NonNullable<RabbitPlan['regen']>): { turns: number; amount: number } | undefined {
  const d = (state.enhance!.regen[side] ??= { turns: 0, amount: 0 });
  return addDot(state, side, d, plan.turns, ENHANCE_REGEN_MAX_TURNS + acornStats(state, owner).regenCap, plan.tick);
}
