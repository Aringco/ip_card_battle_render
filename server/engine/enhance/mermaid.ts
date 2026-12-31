import { ACORN_CAPS, ANIMALS, acornStats, ampAfter, cardOpen, levelOf, mermaidPlan, struckAmp } from 'shared';
import type { Animal, SideId } from 'shared';
import type { Cast, CastResult } from './cast';
import { addPct } from './status';

/** 봉인할 카드 — 고른 카드가 없거나 잠겼으면 지금 쓸 수 있는 것 중 레벨이 가장 높은 것(없으면 열린 것 중). 열린 카드가 없으면 없음 */
function sealTarget(c: Cast, foe: SideId): Animal | undefined {
  if (c.seal && cardOpen(c.state, foe, c.seal)) return c.seal;
  const open = ANIMALS.filter(a => cardOpen(c.state, foe, a));
  const ready = open.filter(a => c.state.enhance!.cooldowns[foe][a] === 0);
  return [...(ready.length > 0 ? ready : open)].sort((a, b) => levelOf(c.state, foe, b) - levelOf(c.state, foe, a))[0];
}

/** 🧜‍♀️ 증폭을 더하고(언제나), 상대가 피하지 않으면 훔치기 → 깎기 → 약화 · 빈틈 · 약점 확대 → 효과 반감 → 봉인. 복제는 applyEnhanceSkill이 한다 */
export function castMermaid(c: Cast): CastResult {
  const { state, side, to, target: foe, rng } = c;
  const enh = state.enhance!;
  const plan = mermaidPlan(state, side);
  delete enh.tree[side].honed.mermaid;
  const out: CastResult = { myHpDelta: 0, oppHpDelta: 0, extraDrawsQueued: 0, procs: [] };

  const ben = state.teams[to];
  ben.pendingMultiplier = ampAfter(ben.pendingMultiplier, plan.add, plan.cap);
  if (plan.echo) enh.tree[to].echo = true;

  // plan.hostile은 복제할 특허랑이 때문에도 참이다 — 그 공격은 타마다 따로 회피를 굴린다
  const hostile = plan.steal + plan.cut + plan.weak + plan.vuln + plan.worsen + plan.seal > 0 || plan.halve;
  if (foe === undefined || !hostile) return out;
  const evade = Math.min(ACORN_CAPS.evade, (enh.evade?.[foe] ?? 0) + acornStats(state, foe).evade);
  if (evade > 0 && rng() * 100 < evade) return { ...out, evaded: true };

  const { stolen, cut, left } = struckAmp(state.teams[foe].pendingMultiplier, plan);
  if (stolen + cut > 0) {
    state.teams[foe].pendingMultiplier = left;
    out.oppMultiplierCut = Math.round((stolen + cut) * 100);
  }
  if (stolen > 0) {
    const me = state.teams[side];
    me.pendingMultiplier = ampAfter(me.pendingMultiplier, stolen * 100, plan.cap);
    out.procs.push({ kind: 'steal', side: foe, amount: Math.round(stolen * 100) });
  }
  if (cut > 0) out.procs.push({ kind: 'cut', side: foe, amount: Math.round(cut * 100) });

  if (plan.weak > 0) out.procs.push({ kind: 'weak', side: foe, amount: addPct(enh.weak, foe, plan.weak, 1).pct });
  // 빈틈은 건 사람의 차례 끝에 센다 — 이번 차례 끝에 하나 줄고 다음 내 차례까지 남는다
  if (plan.vuln > 0) out.procs.push({ kind: 'vuln', side: foe, amount: addPct(enh.vuln, foe, plan.vuln, 2, side).pct });
  if (plan.worsen > 0) out.procs.push({ kind: 'worsen', side: foe, amount: addPct(enh.worsen, foe, plan.worsen, 1).pct });
  if (plan.halve) {
    enh.halved[foe] = true;
    out.procs.push({ kind: 'halve', side: foe });
  }
  const sealed = plan.seal > 0 ? sealTarget(c, foe) : undefined;
  if (sealed) {
    enh.cooldowns[foe][sealed] += plan.seal;
    out.procs.push({ kind: 'seal', side: foe, amount: plan.seal, animal: sealed });
  }
  return out;
}
