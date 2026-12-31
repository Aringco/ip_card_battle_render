// 턴 종료 행동 선택의 "예상 효과" 미리보기(상태를 바꾸지 않는 순수 계산).
// 일반 판은 서버 engine/skills.ts와 같은 공식을 옮겨 적었고, 카드 강화 판은 서버와 **같은 함수**(shared/skillPower.ts)를 부른다.
import {
  acornStats,
  alliesOf,
  ampAfter,
  bleedTickOf,
  canUseSkill,
  capHeal,
  castFactors,
  enhanceCooldownLeft,
  enhanceCooldownShown,
  enhanceHealAfterCut,
  enhanceHealCutOf,
  enhanceShieldAfterCut,
  enhanceShieldCutOf,
  estimateAttack,
  hpCapOf,
  levelOf,
  losesAtZero,
  mermaidPlan,
  opponentsOf,
  rabbitPlan,
  sheepPlan,
  struckAmp,
  tigerPlan,
  winsByReach,
} from 'shared';
import type { CastFactors, MermaidPlan, RabbitPlan, SheepPlan, TigerPlan } from 'shared';
import type { Animal, ClientGameState, EnhanceStatus, SideId } from 'shared';

/**
 * previewSkill/levelOf 등 exp 기반 계산에, 서버가 이미 반영한 진짜 경험치(gameState.teams[team].exp)
 * 대신 "아직 카드가 팀 영역에 도착하는 연출이 끝나지 않아 화면에는 가려서 보여주는" 값
 * (useAnimationQueue의 displayedExp)을 대신 넣어준다. 이게 없으면 카드가 스택에서 팀
 * 쪽으로 날아가는 애니메이션이 끝나기도 전에 레벨업 관련 UI(스킬 선택 패널의 "레벨 N
 * 소모"/글로우, 툴팁 기댓값 등)가 장소를 클릭한 그 즉시 미리 반영돼 버려 "카드가 도착 →
 * 경험치 반영 → 레벨업"이라는 화면상 순서가 깨지는 문제가 있었다.
 */
export function withDisplayedExp(
  gameState: ClientGameState,
  team: SideId,
  displayedExp: Record<Animal, number>,
): ClientGameState {
  return {
    ...gameState,
    teams: {
      ...gameState.teams,
      [team]: { ...gameState.teams[team], exp: displayedExp },
    },
  };
}

/** 레벨 — 서버 엔진과 같은 함수(shared의 skillLevelFor). 카드 강화 판은 누적 경험치 표로 1~5다. */
/** 체력도 같은 방식으로 화면상 값(useAnimationQueue의 displayedHp — 카드 강화의 짝 효과 연출 전)으로 바꿔 끼운다. */
export function withDisplayedHp(gameState: ClientGameState, displayedHp: Record<SideId, number>): ClientGameState {
  // 가릴 것이 없으면(카드 강화가 아닌 판은 언제나) 원래 객체를 그대로 — 매 렌더 새 객체를 만들면 받는 쪽이 다른 상태로 본다
  const changed = Object.keys(gameState.teams).filter(s => displayedHp[s] !== undefined && displayedHp[s] !== gameState.teams[s].hp);
  if (changed.length === 0) return gameState;
  const teams = { ...gameState.teams };
  for (const side of changed) teams[side] = { ...teams[side], hp: displayedHp[side] };
  return { ...gameState, teams };
}

/**
 * 배율·추가 뽑기·지속 효과도 화면상 값(useAnimationQueue의 displayedTeamPatch · displayedStatus — 기술 효과 연출 전)으로 바꿔 끼운다.
 * 팀 패널의 "×N"·"+N회" 스티커와 기술 카드 미리보기가 뽑기 연출이 끝나기 전에 바뀌지 않게 한다(2026-10-29).
 * 가릴 것이 없으면 원래 객체를 그대로 돌려준다.
 */
export function withDisplayedTeams(
  gameState: ClientGameState,
  patch: Readonly<Record<SideId, { pendingMultiplier: number; pendingExtraDraws: number }>>,
  // 카드 강화의 지속 효과 묶음(나눗셈 · 출혈 · 지속 회복) — 연출 전 값. null이면 서버 값 그대로
  status: Readonly<EnhanceStatus> | null,
): ClientGameState {
  const sides = Object.keys(patch).filter(s => gameState.teams[s]);
  if (sides.length === 0 && !status) return gameState;
  const teams = { ...gameState.teams };
  for (const side of sides) teams[side] = { ...teams[side], ...patch[side] };
  const enhance = status && gameState.enhance ? { ...gameState.enhance, ...status } : gameState.enhance;
  return { ...gameState, teams, enhance };
}

export { canUseSkill, levelOf };

/** 카드 강화 판 — 이 카드를 앞으로 못 쓰는 내 차례 수(0이면 지금 쓸 수 있다). 다른 판은 언제나 0. */
export function cooldownOf(gameState: ClientGameState, team: SideId, animal: Animal): number {
  return enhanceCooldownLeft(gameState, team, animal);
}

/**
 * 카드에 "n턴 남음"으로 보일 수 — 이번 차례에 쓴 카드는 저장값의 그 차례 몫(+1)을 뺀 값(shared의 enhanceCooldownShown).
 * ⚠️ 잠금 판정에는 쓰지 말 것(cooldownOf) — 쓴 차례 안에서는 이 값이 0이어도 잠겨 있다.
 */
export function cooldownShownOf(gameState: ClientGameState, team: SideId, animal: Animal): number {
  return enhanceCooldownShown(gameState, team, animal);
}

export interface SkillPreview {
  animal: Animal;
  level: number;
  myHpDelta: number;       // 내 체력 증감 — 항상 0 이상
  oppHpDelta: number;      // 상대 체력 증감 — 항상 0 이하(음수 그대로)
  extraDraws: number;
  multiplierAfter: number; // 인어를 고르면 발동 후 배율, 그 외엔 항상 1(발동하면 소모되므로)
  // 개인전의 특허랑이 — 누구를 노릴지 정해지기 전이라 "상대가 가진 만큼으로 자르기"를 할 수 없다.
  // oppHpDelta는 자르지 않은 값이고, 화면은 "최대"를 붙여 보여준다. 팀전은 언제나 false.
  oppHpIsMax: boolean;
  /** 카드 강화 — 이 기술의 숫자(shared/skillPower.ts의 계획)와 그 배수의 내역. 기술에 맞는 하나만 있다 */
  factors?: CastFactors;
  /** landed · absorbed · burst는 상대가 하나로 정해져 있을 때만 방어를 지난 값이다(여럿이면 방어 전). bleedTick 0이면 막혀서 출혈이 안 걸린다 */
  tiger?: TigerPlan & { landed: number; absorbed: number; burstDamage: number; bleedTick: number };
  /** shieldAdd — 실제로 더해질 보호막 · healCut — 받는 사람에게 걸린 회복 효율 감소(%) */
  rabbit?: RabbitPlan & { shieldAdd: number; healCut: number };
  mermaid?: MermaidPlan;
  sheep?: SheepPlan;
}

/** 배율 문구 — 카드 강화 판은 증폭 %("+40%"), 일반 판은 배수("×3") */
export function ampText(enhance: boolean, multiplier: number): string {
  return enhance ? `+${Math.round((multiplier - 1) * 100)}%` : `×${multiplier}`;
}

/**
 * 이 기술 하나로 **판을 끝낼 수 있는가**(상표토끼·특허랑이만) — 카드 테두리와 상대 선택 버튼에 빨간 빛을 띄우는 근거다.
 *
 * - 팀전: 상표토끼로 내 체력이 승리선에 닿거나, 특허랑이로 상대를 0으로 만들거나 그 강탈로 내가 승리선에 닿으면 승리.
 * - 개인전: 특허랑이로 **어떤 상대든** 0으로 만들 수 있으면(그 상대의 탈락) 그 상대가 targets에 들어간다. 그리고 아직
 *   아무도 승리하지 않았을 때 내가 승리선에 닿으면 **1위 확정**이라 이것도 끝내는 수로 친다(상표토끼, 또는 그만큼
 *   빼앗아 올 수 있는 상대를 노리는 특허랑이). 이미 1위가 나온 뒤의 승리선 도달은 1위가 아니라서 치지 않는다.
 *
 * 계산은 서버 엔진과 같은 공식(레벨 × 배율, 강탈은 상대가 가진 만큼)이다. gameState에는 화면상 경험치
 * (withDisplayedExp)를 넣어 카드가 도착하기 전에 표시가 먼저 뜨지 않게 한다.
 */
/**
 * 대상 고르기의 미리보기(정보 카드 위에 뜨는 줄 — docs/OPPONENT_CARDS_ROADMAP.md R10) — 이 기술을 그 사람에게 쓰면 어떻게 되는가.
 * 특허랑이: 체력 hp → hpAfter(보호막 · 피해 감소를 지난 피해, 체력에서 자른 값 — 서버 acornHit과 같은 순서), shieldHit = 보호막이 받아 낼 양.
 * 디자인어(강화): 그 사람이 쌓아 둔 증폭 multBefore → multAfter. 확률 효과(추가 발동 · 회피 · 쓰러짐 방지)는 넣지 않는다.
 */
export interface TargetPreview {
  hp: number;
  hpAfter?: number;
  shieldHit?: number;
  multBefore?: number;
  multAfter?: number;
  /** 아군에게 쓰는 기술(강화전 팀전) — 추가 뽑기 · 더할 보호막 */
  draws?: number;
  shieldAdd?: number;
}
/** 강화전 팀전 — 이 기술을 그 아군에게 쓰면 */
export function allyPreview(gameState: ClientGameState, team: SideId, animal: Animal, to: SideId): TargetPreview {
  const { hp, pendingMultiplier } = gameState.teams[to];
  const p = previewSkill(gameState, team, animal, to);
  if (animal === 'sheep') return { hp, draws: p.extraDraws };
  if (animal === 'mermaid') return { hp, multBefore: pendingMultiplier, multAfter: p.multiplierAfter };
  return { hp, hpAfter: hp + p.myHpDelta, shieldAdd: p.rabbit?.shieldAdd };
}
export function targetPreview(gameState: ClientGameState, team: SideId, animal: 'tiger' | 'mermaid', foe: SideId): TargetPreview {
  const target = gameState.teams[foe];
  const hp = Math.max(0, target?.hp ?? 0);
  if (!target) return { hp };
  if (animal === 'mermaid') {
    const before = target.pendingMultiplier;
    return { hp, multBefore: before, multAfter: gameState.enhance ? struckAmp(before, mermaidPlan(gameState, team)).left : before };
  }
  if (gameState.enhance) {
    const hit = estimateAttack(gameState, team, foe);
    return { hp, hpAfter: hit.hpAfter, shieldHit: hit.absorbed };
  }
  // 일반 판 — 레벨 × 배율만큼 빼앗는다(가진 만큼만)
  const amount = levelOf(gameState, team, animal) * gameState.teams[team].pendingMultiplier;
  return { hp, hpAfter: Math.max(0, hp - Math.min(amount, hp)) };
}

export function finishingMove(
  gameState: ClientGameState,
  team: SideId,
  animal: Animal,
): { finishes: boolean; targets: SideId[] } {
  const none = { finishes: false, targets: [] as SideId[] };
  if (animal !== 'rabbit' && animal !== 'tiger') return none;
  const me = gameState.teams[team];
  if (!me) return none;
  const level = levelOf(gameState, team, animal);
  if (level <= 0) return none;
  // 카드 강화 판 — 쿨타임 중인 카드로는 끝낼 수 없다. 효과는 previewSkill과 같은 계산이다(특허랑이는 깎기만 한다).
  if (gameState.enhance && cooldownOf(gameState, team, animal) > 0) return none;
  const winHp = gameState.settings.targetScore * 2;
  if (gameState.enhance) {
    const preview = previewSkill(gameState, team, animal);
    const firstWin = !Object.values(gameState.teams).some(t => t.finish?.reason === 'win');
    // 강화전 팀전 — 아군 누구든 목표 체력에 닿게 하면(팀 게이지 +1)
    if (gameState.squads && animal === 'rabbit') {
      const reach = winsByReach(gameState) ? alliesOf(gameState, team).filter(s => gameState.teams[s].hp + previewSkill(gameState, team, 'rabbit', s).myHpDelta >= winHp) : [];
      return { finishes: reach.length > 0, targets: reach };
    }
    if (animal === 'rabbit') return { finishes: winsByReach(gameState) && firstWin && me.hp + preview.myHpDelta >= winHp, targets: [] };
    if (!losesAtZero(gameState)) return none; // 번영전 — 체력 0으로는 끝나지 않는다
    // 확률 효과(치명 · 광란 · 쓰러짐 방지)는 넣지 않는다 — 확률을 화면에 보이게 되면 다시 볼 것
    const targets = opponentsOf(gameState, team).filter(foe => estimateAttack(gameState, team, foe).hpAfter <= 0);
    return { finishes: targets.length > 0, targets };
  }
  const amount = level * me.pendingMultiplier;
  // 개인전에서 승리선 도달이 "1위 확정"인 것은 아직 아무도 승리하지 않았을 때뿐이다.
  const reachingWinIsFirst =
    gameState.mode !== 'individual' || !Object.values(gameState.teams).some(t => t.finish?.reason === 'win');

  if (animal === 'rabbit') return { finishes: reachingWinIsFirst && me.hp + amount >= winHp, targets: [] };

  const targets = opponentsOf(gameState, team).filter(foe => {
    const hp = gameState.teams[foe]?.hp ?? 0;
    return hp <= amount || (reachingWinIsFirst && me.hp + Math.min(amount, hp) >= winHp);
  });
  return { finishes: targets.length > 0, targets };
}

/** to — 이로운 효과를 받을 사람(강화전 팀전의 아군. 기본은 나) */
export function previewSkill(gameState: ClientGameState, team: SideId, animal: Animal, to: SideId = team): SkillPreview {
  const opponent = opponentsOf(gameState, team)[0];
  const level = levelOf(gameState, team, animal);
  const mult = gameState.teams[team].pendingMultiplier;
  const tigerMult = mult;

  let myHpDelta = 0;
  let oppHpDelta = 0;
  let extraDraws = 0;
  let multiplierAfter = 1;
  let oppHpIsMax = false;

  if (gameState.enhance) return enhancePreview(gameState, team, animal, to);

  if (animal === 'sheep') {
    extraDraws = level * mult;
  } else if (animal === 'rabbit') {
    myHpDelta = capHeal(gameState, gameState.teams[team]?.hp ?? 0, level * mult);
  } else if (animal === 'tiger') {
    const amount = level * tigerMult;
    // 개인전은 대상이 정해지기 전이라 자를 상대가 없다 — 자르지 않은 값을 "최대 n"으로 보여준다.
    const steal = gameState.mode === 'individual'
      ? amount
      : Math.min(amount, Math.max(0, gameState.teams[opponent]?.hp ?? 0));
    oppHpIsMax = gameState.mode === 'individual';
    oppHpDelta = -steal;
    myHpDelta = steal;
  } else if (animal === 'mermaid') {
    // 서버 engine/skills.ts와 동일한 합연산 공식 — 곱연산(2^레벨)이 아니라
    // "다음 행동이 이 레벨만큼 더 발동한다"는 뜻으로 배율에 레벨을 더한다.
    multiplierAfter = mult + level;
  }

  return { animal, level, myHpDelta, oppHpDelta, extraDraws, multiplierAfter, oppHpIsMax };
}

/** 카드 강화 판의 미리보기 — 상대가 여럿이면 대상이 정해지기 전이라 방어 전의 값을 "최대"로 보인다 */
function enhancePreview(gameState: ClientGameState, team: SideId, animal: Animal, to: SideId): SkillPreview {
  const base: SkillPreview = {
    animal, level: levelOf(gameState, team, animal), myHpDelta: 0, oppHpDelta: 0, extraDraws: 0, multiplierAfter: 1, oppHpIsMax: false,
    factors: castFactors(gameState, team, animal, { ally: to }),
  };
  const ally = gameState.teams[to];
  if (animal === 'sheep') {
    const sheep = sheepPlan(gameState, team, { ally: to });
    return { ...base, sheep, extraDraws: sheep.draws };
  }
  if (animal === 'mermaid') {
    const mermaid = mermaidPlan(gameState, team);
    return { ...base, mermaid, multiplierAfter: ampAfter(ally.pendingMultiplier, mermaid.add, mermaid.cap) };
  }
  if (animal === 'rabbit') {
    const plan = rabbitPlan(gameState, team, { ally: to });
    const healCut = enhanceHealCutOf(gameState, to);
    // 보호막은 실제로 오른 체력이 아니라 회복량의 % — 체력이 가득 차도 생긴다. 섬멸전은 보호막도 목표 체력까지만
    const shieldAdd = Math.min(
      enhanceShieldAfterCut(Math.round((plan.heal * plan.shieldPct) / 100), enhanceShieldCutOf(gameState, to)),
      Math.max(0, hpCapOf(gameState) - (gameState.enhance?.shield?.[to] ?? 0)),
    );
    return { ...base, rabbit: { ...plan, shieldAdd, healCut }, myHpDelta: capHeal(gameState, ally.hp, enhanceHealAfterCut(plan.heal, healCut)) };
  }
  const foes = opponentsOf(gameState, team);
  const sole = foes.length === 1 ? foes[0] : undefined;
  const plan = tigerPlan(gameState, team, sole);
  const raw = plan.hits.reduce((n, h) => n + h, 0);
  const hit = sole === undefined ? { landed: raw, absorbed: 0, burst: 0, hpAfter: 0 } : estimateAttack(gameState, team, sole);
  const ac = acornStats(gameState, team);
  return {
    ...base,
    oppHpIsMax: sole === undefined,
    oppHpDelta: sole === undefined ? -raw : hit.hpAfter - gameState.teams[sole].hp,
    tiger: {
      ...plan, landed: hit.landed, absorbed: hit.absorbed, burstDamage: hit.burst,
      bleedTick: plan.bleed && hit.landed > 0 ? bleedTickOf(hit.landed, plan.bleed.pct, ac.bleed, ac.bleedFlat) : 0,
    },
  };
}

/** 카드 강화 판의 기술 카드에 얹는 효과 — 한 줄에 하나씩(연출 캡션 — hooks/useAnimationQueue.ts — 과 같은 말을 쓴다) */
export function enhanceEffectParts(p: SkillPreview): string[] {
  const out: string[] = [];
  if (p.sheep) {
    out.push(`다음 턴 카드 +${p.sheep.draws}장`, `무작위 경험치 +${Math.round(p.sheep.exp)}`);
    if (p.sheep.clear) out.push(`쿨타임 초기화 ${p.sheep.clear}장`);
  }
  if (p.rabbit) {
    if (p.myHpDelta > 0) out.push(`내 체력 +${p.myHpDelta}`);
    if (p.rabbit.shieldAdd) out.push(`보호막 +${p.rabbit.shieldAdd}`);
    if (p.rabbit.regen) out.push(`지속 회복 +${p.rabbit.regen.turns}턴`);
    if (p.rabbit.healCut) out.push(`(회복 -${p.rabbit.healCut}% 적용)`);
  }
  if (p.mermaid) {
    const m = p.mermaid;
    out.push(`다음 기술 +${Math.round((p.multiplierAfter - 1) * 100)}%`);
    if (m.weak) out.push(`상대 약화 ${m.weak}%`);
    if (m.vuln) out.push(`상대 빈틈 ${m.vuln}%`);
    if (m.steal) out.push('상대 증폭 훔치기');
    else if (m.cut) out.push('상대 증폭 깎기');
    if (m.seal) out.push('상대 기술 봉인');
    if (m.halve) out.push('상대 효과 반감');
    if (m.copy) out.push(`직전 기술 ${m.copy.pct}% 복제`);
  }
  if (p.tiger) {
    const t = p.tiger;
    out.push(`상대 체력 ${p.oppHpIsMax ? '최대 ' : ''}${p.oppHpDelta}`);
    if (t.hits.length > 1) out.push(`${t.hits.length}번 할퀴기`);
    if (t.bleed && t.bleedTick) out.push(t.bleed.endless ? '출혈(끝없이)' : `출혈 +${t.bleed.turns}턴`);
    if (t.healCut) out.push(`상대 회복 -${t.healCut}%`);
  }
  if (p.factors && p.factors.weak < 1) out.push(`(약화 -${Math.round((1 - p.factors.weak) * 100)}% 적용)`);
  if (p.factors && p.factors.halved < 1) out.push('(반감 적용)');
  return out;
}
