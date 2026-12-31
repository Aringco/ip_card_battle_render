import { emptyShelter, enhanceHealCutOf, enhanceShieldCutOf, rabbitPlan, rankOf } from 'shared';
import { acornProcExtra, addShield } from '../acorn';
import type { Cast, CastResult } from './cast';
import { addRegen } from './dots';
import { cleanseOne, healSide, reduceBad } from './status';

/** 상표토끼 — 회복 → 보호막 → 지혈 → 정화 → 지속 회복 → 다음 차례까지의 보호. 고른 카드는 쓴 사람(side)의 것, 드는 곳은 받는 사람(to)이다 */
export function castRabbit(c: Cast): CastResult {
  const { state, side, to, rng } = c;
  const enh = state.enhance!;
  const plan = rabbitPlan(state, side, c.opts);

  const acornProc = acornProcExtra(state, side, plan.heal, rng);
  const raw = plan.heal + acornProc;
  const healCut = enhanceHealCutOf(state, to);
  const healed = healSide(state, to, raw);
  // 보호막의 기준은 실제로 오른 체력이 아니라 회복량(회복 효율 감소 · 상한 전)이다 — 체력이 가득 차도 생긴다(2026-11-30 요청)
  const shieldCut = plan.shieldPct > 0 ? enhanceShieldCutOf(state, to) : 0;
  const shieldAdded = addShield(state, to, Math.round((raw * plan.shieldPct) / 100));

  const cleanse: NonNullable<CastResult['cleanse']> = [];
  if (plan.staunch > 0 && (enh.bleed[to]?.turns ?? 0) > 0) cleanse.push(reduceBad(state, to, 'bleed', plan.staunch));
  const gone = plan.cleanse ? cleanseOne(state, to, Infinity, rng) : null;
  if (gone) cleanse.push(gone);

  const regenAdded = plan.regen ? addRegen(state, to, side, plan.regen) : undefined;

  // 같은 차례에 두 번 쓰면 큰 쪽(상한은 0이 아닌 작은 쪽) · 생명의 샘은 더한다
  const s = (enh.shelter[to] ??= emptyShelter());
  s.guard = Math.max(s.guard, plan.guard);
  s.cap = s.cap > 0 && plan.cap > 0 ? Math.min(s.cap, plan.cap) : s.cap || plan.cap;
  s.absorb = Math.max(s.absorb, plan.absorb);
  s.spring += plan.spring;

  if (!c.copy && rankOf(state, side, 'RR2') > 0) enh.tree[side].bash = true;
  state.teams[side].skillStats.rabbit.totalHpGained += healed;

  return {
    myHpDelta: healed,
    oppHpDelta: 0,
    extraDrawsQueued: 0,
    procs: [],
    ...(acornProc > 0 ? { acornProc } : {}),
    ...(healCut > 0 && raw > 0 ? { healCutUsed: healCut } : {}),
    ...(shieldAdded > 0 ? { shieldAdded } : {}),
    ...(shieldCut > 0 && raw > 0 ? { shieldCutUsed: shieldCut } : {}),
    ...(cleanse.length > 0 ? { cleanse } : {}),
    ...(regenAdded ? { regenAdded } : {}),
  };
}
