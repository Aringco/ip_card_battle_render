import type { Animal, GameState, SideId } from './types';
import { ACORN_CAPS, acornAttackPct, acornBleedAmount, acornBleedTaken, acornHpPct, acornRegenAmount, acornSideOf, acornSkillFactor, acornStats, squadCardsOf } from './acorn';
import { squadSkillPct } from './acornSquad';
import { enhanceCardTier, enhanceLevel, enhanceVulnOf, enhanceWeakOf, enhanceWorsenOf } from './enhance';
import { losesAtZero } from './sides';
import { TREE, TREE_BASE, TREE_PROMO, TREE_SHEEP_EXP, treeRank, treeStrength } from './skillTree';
import type { TreeCardId, TreeSide } from './skillTree';

// ─── 기술 한 번이 내는 숫자 — 서버 엔진 · 봇 · 화면 미리보기가 **모두 이 파일만** 본다 ─────────────────
// 순서(docs/SKILL_TREE_CONCEPT.md §3-1 · §8-10): 카드의 힘(처음 값 × (1 + 승격 + 기본 강화)) → 증폭 · 도토리 · 약화 → 부가/희귀/전설 %
// → 승리 방식의 버프 → 보호막. 여기 있는 함수는 상태를 고치지 않고 무작위도 굴리지 않는다(확률은 %로 돌려준다).

type S = GameState;

/** 승리 방식의 버프 — 섬멸전은 공격, 번영전은 회복 */
export const ENHANCE_WIN_BUFF = { annihilate: { tiger: 1.3 }, recovery: { rabbit: 1.5 } } as const;
export function winBuffOf(state: Pick<S, 'settings'>, animal: Animal): number {
  if (animal === 'tiger' && state.settings.winMode === 'annihilate') return ENHANCE_WIN_BUFF.annihilate.tiger;
  if (animal === 'rabbit' && state.settings.winMode === 'recovery') return ENHANCE_WIN_BUFF.recovery.rabbit;
  return 1;
}

export interface CastOpts {
  /** 강화전 팀전 — 이로운 효과를 받는 아군(없으면 나) */
  ally?: SideId;
  /** 복제로 나온 기술 — 효과 %. 한 번 쓰고 사라지는 것(증폭 · 효과 반감 · 기술 강화 · 방패 치기 · 씨앗 · 도토리의 다음 기술 %)은 들지도, 쓰지도 않는다 */
  copy?: number;
}

export function treeSideOf(state: Pick<S, 'enhance'>, side: SideId): TreeSide | undefined {
  return state.enhance?.tree[side];
}
/** 이 편이 그 카드를 고른 단계(없으면 0) */
export function rankOf(state: Pick<S, 'enhance'>, side: SideId, id: TreeCardId): number {
  return treeRank(treeSideOf(state, side), id);
}
const tierOf = (state: Pick<S, 'teams'>, side: SideId, animal: Animal) => enhanceCardTier(animal, enhanceLevel(animal, state.teams[side].exp[animal]));

/** 카드의 힘 — 처음 값에 곱하는 배수(승격 + 기본 강화). 아무것도 안 고른 Lv.1이 1이다 */
export function strengthOf(state: Pick<S, 'teams' | 'enhance'>, side: SideId, animal: Animal): number {
  return treeStrength(animal, tierOf(state, side, animal), treeSideOf(state, side)?.cards[animal].base ?? 0);
}

/** 지금 걸린 약화가 실제로 깎는 비율(%) — 도토리 카드의 '약화 무시'를 덜어 낸 값 */
export function weakTakenOf(state: S, side: SideId): number {
  const weak = enhanceWeakOf(state, side);
  if (weak <= 0) return 0;
  const a = acornSideOf(state, side);
  return a?.boostIgnoreDiv ? 0 : weak * (1 - Math.min(100, acornStats(state, side).divIgnore) / 100);
}

/** 고른 기술(디자인어 제외)의 효과에 곱하는 배수를 하나하나 — 툴팁의 산출식이 이 값들을 그대로 늘어놓는다 */
export interface CastFactors {
  strength: number;
  /** 증폭(1 = 없음) */
  amp: number;
  /** 도토리 카드의 기술 효과(팀전 카드 포함) */
  acorn: number;
  /** 약화(1 = 없음) */
  weak: number;
  halved: number;
  honed: number;
  copy: number;
  buff: number;
  /** 모두 곱한 값 */
  total: number;
}
export function castFactors(state: S, side: SideId, animal: Animal, opts: CastOpts = {}): CastFactors {
  const tree = treeSideOf(state, side);
  const copy = opts.copy === undefined ? 1 : opts.copy / 100;
  const own = opts.copy === undefined;
  const plain = animal === 'mermaid';
  const f = {
    strength: strengthOf(state, side, animal),
    amp: plain || !own ? 1 : state.teams[side].pendingMultiplier,
    acorn: plain ? 1
      : own ? acornSkillFactor(state, side) + squadSkillPct(state, side, opts.ally ?? side, squadCardsOf(state, side)) / 100
        : 1 + Math.min(ACORN_CAPS.skill, acornStats(state, side).skill) / 100,
    weak: plain ? 1 : 1 - weakTakenOf(state, side) / 100,
    halved: !plain && own && state.enhance?.halved[side] ? TREE.halve / 100 : 1,
    honed: own ? 1 + (tree?.honed[animal] ?? 0) / 100 : 1,
    copy,
    buff: winBuffOf(state, animal),
  };
  return { ...f, total: f.strength * f.amp * f.acorn * f.weak * f.halved * f.honed * f.copy * f.buff };
}

// ─── 🐯 ──────────────────────────────────────────────────────────────────

export interface TigerPlan {
  /** 타마다의 피해(대상의 방어 전 · 치명 아님) — 첫 타에는 방패 치기의 덤이 들어 있다 */
  hits: number[];
  /** 광란으로 덧붙는 타의 피해와 최대 횟수(0 = 광란 없음) */
  frenzyHit: number;
  frenzyMax: number;
  /** 치명 확률(%) · 치명타의 배수 */
  critPct: number;
  critMult: number;
  /** 방패 치기로 첫 타에 더한 피해 */
  bash: number;
  /** 출혈 — 체력에 든 피해의 pct%씩 turns턴. 없으면 null */
  bleed: { pct: number; turns: number; endless: boolean } | null;
  /** 걸려 있던 출혈을 터뜨리는 %(0 = 없음) */
  burst: number;
  /** 맞은 상대의 회복 효율 · 보호막 획득 −%(다음 1턴) */
  healCut: number;
  shieldCut: number;
}
/** 대상이 없으면(아직 안 골랐으면) 대상에 달린 %는 빠진다 */
export function tigerPlan(state: S, side: SideId, target: SideId | undefined, opts: CastOpts = {}): TigerPlan {
  const own = opts.copy === undefined;
  const r = (id: TreeCardId) => rankOf(state, side, id);
  const ac = acornStats(state, side);
  const treePct = (r('TR11') > 0 && treeSideOf(state, side)?.struck ? TREE.revenge : 0) + (r('TL1') > 0 ? TREE.deathblow : 0);
  const power = TREE_BASE.tiger * castFactors(state, side, 'tiger', opts).total * (1 + treePct / 100)
    * (1 + acornAttackPct(state, side, target) / 100) * (1 + (target === undefined ? 0 : enhanceVulnOf(state, target)) / 100);
  const storm = r('TL2') > 0;
  const each = storm ? TREE.stormHit / 100 : 1;
  const count = (1 + r('T1')) * (storm ? 2 : 1);
  const extra = (r('TR4') > 0 ? TREE.extraHitWild : TREE.extraHit) / 100;
  const hits = Array.from({ length: count }, (_, i) => Math.round(power * each * (i === 0 ? 1 : extra)));
  const bash = own && r('RR2') > 0 && treeSideOf(state, side)?.bash ? Math.round(((state.enhance?.shield?.[side] ?? 0) * TREE.bash) / 100) : 0;
  hits[0] += bash;
  const bleeding = target !== undefined && (state.enhance?.bleed[target]?.turns ?? 0) > 0;
  const endless = r('TL3') > 0;
  return {
    hits,
    frenzyHit: Math.round(power * each * extra),
    frenzyMax: r('TR6') > 0 ? TREE.frenzyMax : 0,
    critPct: Math.min(TREE.critCap, r('T6') * TREE.crit),
    critMult: TREE.critDmg / 100,
    bash,
    bleed: r('T2') > 0
      ? { pct: (TREE.bleedPct + r('T3') * TREE.bleedPctStep) * (endless ? TREE.endlessBleed / 100 : 1), turns: TREE.bleedTurns + ac.bleedTurns, endless }
      : null,
    burst: r('TR2') > 0 ? TREE.burst : 0,
    healCut: Math.min(ACORN_CAPS.healCut, r('T10') * TREE.healCut + ac.healCut + (bleeding ? ac.healCutBleed : 0)),
    shieldCut: Math.min(ACORN_CAPS.shieldCut, ac.shieldCut),
  };
}
/** 출혈 한 턴의 양 — 체력에 든 피해의 pct%에 도토리 카드의 출혈 % · 고정 피해를 얹는다 */
export function bleedTickOf(landed: number, pct: number, bonusPct: number, flat: number): number {
  return acornBleedAmount(Math.round((landed * pct) / 100), bonusPct, flat);
}

/** 공격 한 번(여러 타)을 맞는 쪽의 방어 — **공격이 시작될 때 한 번** 정하고 타마다 defendHit에 넘긴다 */
export interface AttackDefense {
  /** 타마다 곱하는 배수(피해 감소 · 다음 공격 −%) */
  mult: number;
  /** 쓰이는 '다음 공격 −%'(엔진이 지운다) */
  ward: number;
  /** 보호막을 그대로 지나가는 % */
  pierce: number;
  /** 이 공격에서 더 받을 수 있는 피해(불가침 — 없으면 Infinity). defendHit이 줄인다 */
  left: number;
}
export function attackDefense(state: S, attacker: SideId, victim: SideId): AttackDefense {
  const as = acornStats(state, attacker);
  const va = acornSideOf(state, victim);
  const vs = acornStats(state, victim);
  const shelter = state.enhance?.shelter[victim];
  const raw = vs.guard + (shelter?.guard ?? 0) + (va && va.firstHitTurn !== state.turn ? vs.guardFirst : 0)
    + (state.teams[victim].hp <= acornHpPct(state, 30) ? vs.guardLow : 0);
  const guard = Math.min(ACORN_CAPS.guard, raw) * (1 - Math.min(100, as.pierce) / 100);
  const ward = va?.ward ?? 0;
  return { mult: (1 - guard / 100) * (1 - ward / 100), ward, pierce: Math.min(100, as.shieldPierce), left: shelter?.cap ? shelter.cap : Infinity };
}
/** 한 타 — 보호막이 막은 양과 체력으로 간 피해(남은 체력에서 자르기 전). def.left를 그 자리에서 줄인다 */
export function defendHit(def: AttackDefense, raw: number, shield: number): { absorbed: number; landed: number } {
  const dmg = Math.min(def.left, Math.round(raw * def.mult));
  def.left -= dmg;
  const absorbed = Math.min(shield, Math.round(dmg * (1 - def.pierce / 100)));
  return { absorbed, landed: dmg - absorbed };
}
/** 걸려 있는 출혈을 터뜨리는 양(출혈 폭발) — 남은 피해의 합 × burst%. 받는 쪽의 출혈 감소까지 든 값 */
export function burstDamageOf(state: S, victim: SideId, burst: number): number {
  const b = state.enhance?.bleed[victim];
  if (!b || b.turns <= 0 || burst <= 0) return 0;
  return acornBleedTaken(state, victim, Math.round((b.amount * b.turns * burst * enhanceWorsenOf(state, victim)) / 100));
}

/** 이 공격이 끝난 뒤의 대상 — 확률(치명 · 광란 · 회피 · 추가 발동 · 쓰러짐 방지 · 반사)은 넣지 않는다. 미리보기 · 끝내는 수 · 봇이 함께 쓴다 */
export function estimateAttack(state: S, side: SideId, victim: SideId, opts: CastOpts = {}): { landed: number; absorbed: number; burst: number; hpAfter: number } {
  const plan = tigerPlan(state, side, victim, opts);
  const def = attackDefense(state, side, victim);
  let shield = state.enhance?.shield?.[victim] ?? 0;
  let hp = state.teams[victim].hp;
  let landed = 0;
  let absorbed = 0;
  for (const raw of plan.hits) {
    if (hp <= 0 && losesAtZero(state)) break;
    const hit = defendHit(def, raw, shield);
    shield -= hit.absorbed;
    absorbed += hit.absorbed;
    landed += hit.landed;
    hp = Math.max(0, hp - hit.landed);
  }
  const burst = hp > 0 ? burstDamageOf(state, victim, plan.burst) : 0;
  return { landed, absorbed, burst, hpAfter: Math.max(0, hp - burst) };
}

// ─── 🐰 ──────────────────────────────────────────────────────────────────

export interface RabbitPlan {
  /** 회복량(받는 쪽의 회복 효율 감소 · 체력 상한 전) */
  heal: number;
  /** 회복량의 이만큼(%)을 보호막으로 */
  shieldPct: number;
  regen: { turns: number; tick: number } | null;
  /** 내게 걸린 출혈의 남은 턴 −n */
  staunch: number;
  /** 나쁜 효과 하나를 없앤다 */
  cleanse: boolean;
  /** 다음 내 차례가 시작될 때까지 — 받는 공격 피해 −% · 한 번에 받는 피해의 상한(0 = 없음) · 받은 피해를 되돌리는 % */
  guard: number;
  cap: number;
  absorb: number;
  /** 다음 내 차례가 시작될 때 회복할 양(생명의 샘) */
  spring: number;
}
export function rabbitPlan(state: S, side: SideId, opts: CastOpts = {}): RabbitPlan {
  const r = (id: TreeCardId) => rankOf(state, side, id);
  const ac = acornStats(state, side);
  const legend = r('RL1') > 0 ? 1 + TREE.bloom / 100 : r('RL2') > 0 || r('RL3') > 0 ? TREE.legendHeal / 100 : 1;
  const heal = Math.round(TREE_BASE.rabbit * castFactors(state, side, 'rabbit', opts).total * legend);
  const shieldPct = r('RL1') > 0 ? 0
    : ((r('R1') > 0 ? TREE.shield + r('R2') * TREE.shieldStep : 0) + ac.healShield) * (r('RL2') > 0 ? TREE.fortress : 1);
  return {
    heal,
    shieldPct,
    regen: r('R3') > 0 ? { turns: TREE.regenTurns + ac.regenTurns, tick: acornRegenAmount(Math.round((heal * TREE.regen) / 100), ac) } : null,
    staunch: r('R7') * TREE.staunch,
    cleanse: r('RR8') > 0,
    guard: r('R8') * TREE.hide,
    cap: r('RL3') > 0 ? TREE.hitCap : 0,
    absorb: r('RR5') > 0 ? TREE.absorb : 0,
    spring: r('RR6') > 0 ? Math.round((heal * TREE.spring) / 100) : 0,
  };
}

// ─── 🧜‍♀️ ──────────────────────────────────────────────────────────────────

export interface MermaidPlan {
  /** 더할 증폭(%) · 증폭이 멈추는 값(%) */
  add: number;
  cap: number;
  /** 상대에게 — 약화 · 빈틈(%) · 쌓아 둔 증폭 깎기(%) · 훔치기(%) · 봉인(쿨타임 +n) · 약점 확대(%) · 효과 반감 */
  weak: number;
  vuln: number;
  cut: number;
  steal: number;
  seal: number;
  worsen: number;
  halve: boolean;
  /** 겹무늬 — 증폭이 다음 기술 두 개에 든다 */
  echo: boolean;
  /** 이어서 따라 할 기술 */
  copy: { animal: Exclude<Animal, 'mermaid'>; pct: number } | null;
  /** 상대를 골라야 하는가 */
  hostile: boolean;
}
export function mermaidPlan(state: S, side: SideId): MermaidPlan {
  const r = (id: TreeCardId) => rankOf(state, side, id);
  const promo = 1 + TREE_PROMO.mermaid[tierOf(state, side, 'mermaid')] / 100;
  const last = treeSideOf(state, side)?.last;
  const copyPct = r('ML5') > 0 ? TREE.perfectCopy : r('MR1') > 0 ? TREE.copy : 0;
  const plan = {
    add: Math.round(TREE_BASE.mermaid * castFactors(state, side, 'mermaid').total),
    cap: r('ML1') > 0 ? TREE.ampCapMaster : TREE.ampCap,
    weak: r('M1') > 0 && r('ML1') === 0 ? Math.round((TREE.weak + r('M2') * TREE.weakStep) * promo) : 0,
    vuln: Math.round(r('M4') * TREE.vuln * promo),
    cut: r('M5') > 0 ? TREE.cut : 0,
    steal: r('MR3') > 0 ? TREE.steal : 0,
    seal: r('MR5') > 0 ? TREE.seal : 0,
    worsen: r('MR6') > 0 ? TREE.worsen : 0,
    halve: r('ML3') > 0,
    echo: r('MR4') > 0,
    copy: copyPct > 0 && last !== undefined && last !== 'mermaid' ? { animal: last, pct: copyPct } : null,
  };
  return { ...plan, hostile: plan.weak + plan.vuln + plan.cut + plan.steal + plan.seal + plan.worsen > 0 || plan.halve || plan.copy?.animal === 'tiger' };
}
const round2 = (v: number) => Math.round(v * 100) / 100;
/** 증폭을 더한 뒤의 배수(pendingMultiplier — 1 = 없음). 이미 상한보다 높으면(걸작을 가진 아군이 걸어 준 것) 깎지 않는다 */
export function ampAfter(current: number, addPct: number, capPct: number): number {
  return Math.max(current, Math.min(1 + capPct / 100, round2(current + addPct / 100)));
}
/** 상대가 쌓아 둔 증폭에 디자인어가 하는 일 — 훔치기 먼저, 그다음 남은 것을 깎는다(모두 배수의 몫, 0.4 = 40%p) */
export function struckAmp(current: number, plan: Pick<MermaidPlan, 'steal' | 'cut'>): { stolen: number; cut: number; left: number } {
  const stolen = round2(((current - 1) * plan.steal) / 100);
  const cut = round2(((current - 1 - stolen) * plan.cut) / 100);
  return { stolen, cut, left: round2(current - stolen - cut) };
}
/** 증폭을 쓴 뒤 남는 배수 — 겹무늬가 걸려 있으면 절반, 아니면 여운만큼 */
export function ampLeft(state: S, side: SideId): number {
  const left = treeSideOf(state, side)?.echo ? TREE.echo : rankOf(state, side, 'M7') * TREE.linger;
  return round2(1 + ((state.teams[side].pendingMultiplier - 1) * left) / 100);
}

// ─── 🐑 ──────────────────────────────────────────────────────────────────

export interface SheepPlan {
  draws: number;
  /** 카드 하나가 받는 경험치 — 반올림 전(반 · 30%를 곱한 뒤 카드마다 반올림한다) */
  exp: number;
  /** 온전히 받는 한 장 말고 절반씩 더 받는 카드 수 · 나머지가 받는 % */
  together: number;
  rest: number;
  /** 레벨이 가장 낮은 카드가 받을 때 +% */
  lowest: number;
  /** 다른 카드 하나의 쿨타임을 줄일 확률(%) · 쿨타임을 없앨 카드 수 */
  tune: number;
  clear: number;
  /** 이 경험치로 레벨이 오른 카드의 다음 효과 +% · 후보 수 */
  hone: number;
  wide: boolean;
}
/** 나보다 카드 레벨 합이 높은 상대가 있는가(따라잡기) */
function isBehind(state: S, side: SideId): boolean {
  const sum = (s: SideId) => (Object.keys(state.teams[s].exp) as Animal[]).reduce((n, a) => n + enhanceLevel(a, state.teams[s].exp[a]), 0);
  const squad = Object.values(state.squads ?? {}).find(q => q.sides.includes(side));
  return Object.keys(state.teams).some(s => s !== side && !state.teams[s].finish && !squad?.sides.includes(s) && sum(s) > sum(side));
}
export function sheepPlan(state: S, side: SideId, opts: CastOpts = {}): SheepPlan {
  const r = (id: TreeCardId) => rankOf(state, side, id);
  const seeds = opts.copy === undefined && r('SR9') > 0 ? (treeSideOf(state, side)?.seed ?? 0) * TREE.seed : 0;
  const growth = castFactors(state, side, 'sheep', opts).total
    * (1 + ((r('SR7') > 0 && isBehind(state, side) ? TREE.catchUp : 0) + seeds) / 100)
    * (r('SL2') > 0 ? 1 - TREE.geniusCost / 100 : 1);
  return {
    draws: Math.round(TREE_BASE.sheep * growth * (r('SL4') > 0 ? TREE.harvest : 1)),
    exp: TREE_SHEEP_EXP * growth,
    together: r('S2'),
    rest: r('SR2') > 0 ? TREE.rest : 0,
    lowest: r('S4') * TREE.lowest,
    tune: r('S7') * TREE.tune,
    clear: (r('SR5') > 0 ? 1 : 0) + (r('SL3') > 0 ? TREE.overhaul : 0),
    hone: r('S5') * TREE.hone,
    wide: r('SR3') > 0,
  };
}
/** 짝으로 얻는 경험치에 더하는 %(경험치 배율) */
export function treeExpPct(state: Pick<S, 'enhance'>, side: SideId): number {
  return rankOf(state, side, 'S1') * TREE.expBonus;
}

// ─── 쿨타임 ────────────────────────────────────────────────────────────────

/** 쓴 뒤 건너뛰는 내 차례 수 — 등급마다(§3-3). 세질수록 자주 못 쓴다 */
export const ENHANCE_COOLDOWNS: Record<Animal, Record<ReturnType<typeof enhanceCardTier>, number>> = {
  rabbit: { bronze: 0, silver: 1, gold: 2, rainbow: 2 },
  tiger: { bronze: 1, silver: 1, gold: 2, rainbow: 3 },
  mermaid: { bronze: 1, silver: 2, gold: 2, rainbow: 3 },
  sheep: { bronze: 0, silver: 1, gold: 1, rainbow: 2 },
};
const COOLDOWN_LEGEND: Partial<Record<Animal, TreeCardId>> = { tiger: 'TL1', mermaid: 'ML5', sheep: 'SL4' };
/** 지금 쓰면 걸릴 쿨타임 — 등급 · 승리 방식(섬멸전의 특허랑이는 언제나 1) · 고른 전설까지. 이미 돌고 있는 쿨타임은 바꾸지 않는다 */
export function enhanceCooldownOf(state: S, side: SideId, animal: Animal): number {
  const legend = COOLDOWN_LEGEND[animal];
  const base = animal === 'tiger' && state.settings.winMode === 'annihilate' ? ENHANCE_COOLDOWNS.tiger.bronze : ENHANCE_COOLDOWNS[animal][tierOf(state, side, animal)];
  return base + (legend && rankOf(state, side, legend) > 0 ? 1 : 0);
}
