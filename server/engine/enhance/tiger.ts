import { ACORN_CAPS, ENHANCE_HEAL_CUT_TURNS, TREE, acornStats, burstDamageOf, losesAtZero, rankOf, tigerPlan } from 'shared';
import type { AcornRescue, AttackDefense, SkillHit, SkillProc } from 'shared';
import { acornBleed, acornHit, acornProcExtra, openAttack, strikeBack } from '../acorn';
import type { Cast, CastResult } from './cast';
import { addBleed } from './dots';
import { addPct, healSide } from './status';

/**
 * 특허랑이 — 타마다 회피 → 치명 → 방어(보호막 · 체력) → 가시를 지나고, 타가 모두 끝난 뒤 출혈 폭발 → 새 출혈 → 회복 · 보호막 감소를 건다.
 * 한 타도 맞지 않았으면 뒤의 것은 하나도 들지 않는다.
 */
export function castTiger(c: Cast): CastResult {
  const { state, side, target, rng } = c;
  if (target === undefined) return { myHpDelta: 0, oppHpDelta: 0, extraDrawsQueued: 0, procs: [] };
  const enh = state.enhance!;
  const me = state.teams[side];
  const foe = state.teams[target];
  const plan = tigerPlan(state, side, target, c.opts);
  const evadePct = Math.min(ACORN_CAPS.evade, (enh.evade?.[target] ?? 0) + acornStats(state, target).evade);
  const deadly = losesAtZero(state);
  const down = (hp: number) => deadly && hp <= 0;

  const procs: SkillProc[] = [];
  const rescue: AcornRescue[] = [];
  const hits: SkillHit[] = [];
  const raws = [...plan.hits];
  let frenzy = plan.frenzyMax;
  let def: AttackDefense | null = null; // 피하지 못한 첫 타에서 연다 — 모두 피하면 "다음 공격 −%"가 쓰이지 않는다
  let dealt = 0;
  let landed = 0;
  let absorbed = 0;
  let reflected = 0;
  let acornProc = 0;

  for (let i = 0; i < raws.length && !down(foe.hp) && !down(me.hp); i++) {
    if (evadePct > 0 && rng() * 100 < evadePct) {
      hits.push({ damage: 0, absorbed: 0, evaded: true, hpAfter: foe.hp });
      continue;
    }
    def ??= openAttack(state, side, target);
    // 첫 타에 얹는 덤(방패 치기 · 도토리의 추가 발동)에는 치명 배수를 곱하지 않는다
    const bash = i === 0 ? plan.bash : 0;
    if (i === 0) acornProc = acornProcExtra(state, side, plan.hits.reduce((n, h) => n + h, -plan.bash), rng);
    if (bash > 0) procs.push({ kind: 'bash', side: target, amount: bash });
    const crit = plan.critPct > 0 && rng() * 100 < plan.critPct;
    if (crit && frenzy > 0) {
      frenzy -= 1;
      raws.push(plan.frenzyHit);
    }
    const raw = (raws[i] - bash) * (crit ? plan.critMult : 1) + bash + (i === 0 ? acornProc : 0);
    const hit = acornHit(state, side, target, raw, def, rng);
    dealt += hit.dealt;
    landed += hit.landed;
    absorbed += hit.absorbed;
    reflected += hit.reflected;
    rescue.push(...hit.rescue);
    hits.push({ damage: hit.dealt, absorbed: hit.absorbed, ...(crit ? { crit: true as const } : {}), hpAfter: foe.hp });
    // 가시 보호막 — 막은 만큼의 일부가 공격자의 체력으로 돌아온다
    if (hit.absorbed > 0 && rankOf(state, target, 'RR1') > 0) {
      const back = strikeBack(state, side, (hit.absorbed * TREE.thorns) / 100);
      if (back.lost > 0) procs.push({ kind: 'thorns', side, amount: back.lost });
      rescue.push(...back.rescue);
    }
  }
  // 상표토끼를 쓴 뒤 **첫** 공격에만 든다 — 덤이 0이었거나 피했어도 쓴 것이다
  if (!c.copy) enh.tree[side].bash = false;

  let drained = 0;
  let bleedAdded: CastResult['bleedAdded'];
  let healCutAdded: CastResult['healCutAdded'];
  let shieldCutAdded: CastResult['shieldCutAdded'];
  if (def) enh.tree[target].struck = true;
  if (def && !down(foe.hp)) {
    if (plan.burst > 0 && enh.bleed[target]?.turns > 0) {
      const burst = acornBleed(state, target, 0, burstDamageOf(state, target, plan.burst));
      enh.bleed[target] = { turns: 0, amount: 0 };
      dealt += burst.lost;
      rescue.push(...burst.rescue);
      procs.push({ kind: 'burst', side: target, amount: burst.lost });
      // 흡혈 — 내가 터뜨린 출혈도 내가 건 출혈이다. 가시 · 반사로 이미 쓰러졌으면 되살아나지 않는다
      if (rankOf(state, side, 'TR1') > 0 && !down(me.hp)) drained = healSide(state, side, Math.round((burst.lost * TREE.drain) / 100));
    }
    if (!down(foe.hp)) {
      if (plan.bleed && landed > 0) bleedAdded = addBleed(state, target, side, landed, plan.bleed);
      if (plan.healCut > 0) healCutAdded = addPct(enh.healCut, target, plan.healCut, ENHANCE_HEAL_CUT_TURNS);
      if (plan.shieldCut > 0) shieldCutAdded = addPct((enh.shieldCut ??= {}), target, plan.shieldCut, ENHANCE_HEAL_CUT_TURNS);
    }
  }
  me.skillStats.tiger.totalHpGained += drained;

  return {
    myHpDelta: drained,
    oppHpDelta: 0 - dealt,
    extraDrawsQueued: 0,
    hits,
    procs,
    ...(def ? {} : { evaded: true as const }),
    ...(absorbed > 0 ? { shieldAbsorbed: absorbed } : {}),
    ...(def && def.ward > 0 ? { wardUsed: def.ward } : {}),
    ...(reflected > 0 ? { reflected } : {}),
    ...(acornProc > 0 ? { acornProc } : {}),
    ...(bleedAdded ? { bleedAdded } : {}),
    ...(healCutAdded ? { healCutAdded } : {}),
    ...(shieldCutAdded ? { shieldCutAdded } : {}),
    ...(rescue.length > 0 ? { rescue } : {}),
  };
}
