// 턴 종료 행동 선택의 "예상 효과" 미리보기 — 서버 engine/skills.ts와 동일한
// 공식을 클라이언트에서 그대로 복제한다(상태를 바꾸지 않는 순수 계산).
import {
  canUseSkill,
  levelOf,
  enhanceOppMultiplierAfter,
  enhanceCooldownLeft,
  enhanceCooldownShown,
  enhanceMermaidAfter,
  enhanceAmount,
  ACORN_CAPS,
  acornAttackPct,
  acornHpPct,
  acornSideOf,
  acornBleedAmount,
  acornDivisor,
  acornRegenAmount,
  acornSkillFactor,
  acornStats,
  enhanceDivisorOf,
  enhanceDotTick,
  enhanceHealAfterCut,
  enhanceHealCutOf,
  enhanceMermaidDivide,
  enhanceMermaidDivideTurns,
  enhanceMermaidOppDivide,
  enhanceOverMultiplier,
  enhanceMermaidEvadePct,
  enhanceRabbitCleanse,
  enhanceRabbitRegenTurns,
  enhanceRabbitShieldPct,
  enhanceSheepCooldownCards,
  enhanceSheepCooldownCut,
  enhanceSheepExp,
  enhanceSheepExpStack,
  enhanceTigerBleedTurns,
  enhanceTigerHealCut,
  enhanceTigerPurges,
  enhanceValue,
  ENHANCE_BLEED_MAX_TURNS,
  ENHANCE_DIVISOR_MAX_TURNS,
  ENHANCE_REGEN_MAX_TURNS,
  opponentsOf,
  skillLevelFor,
  losesAtZero,
  winsByReach,
  capHeal,
  hpCapOf,
  enhanceShieldAfterCut,
  enhanceShieldCutOf,
  alliesOf,
  squadCardsOf,
  squadSkillPct,
} from 'shared';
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
  // 카드 강화 — 실용신양이 무작위 카드에 주는 경험치(배율 무관 — Lv.6+ 중첩 배수는 곱한 값)와 그 배수 · 디자인어 Lv.6+가 상대 배율을 나누는 수(Infinity = ×1로). 없으면 0
  randomExp?: number;
  randomExpStack?: number;
  oppMultiplierDivide?: number;
  // 카드 강화 — 디자인어 Lv.Max가 상대 기술 효과에 거는 나눗셈 · 이 기술에 지금 걸려 있는 나눗셈(상대 디자인어). 없으면 1
  oppDivisor?: number;
  divisor?: number;
  // 카드 강화(배율 무관) — 디자인어 나눗셈의 턴 · 실용신양 쿨타임 감소(턴 · 장수) · 상표토끼 정화와 지속 회복 · 특허랑이 출혈 턴(없으면 0)
  oppDivisorTurns?: number;
  cooldownCut?: number;
  cooldownCards?: number;
  cleanse?: number;
  regenTurns?: number;
  bleedTurns?: number;
  // 카드 강화 — 상표토끼 지속 회복 · 특허랑이 출혈의 한 턴의 양(그 카드 수치의 50% — 서버 addDot과 같은 계산)
  regenTick?: number;
  // 카드 강화 — 상표토끼가 더할 보호막(서버 addShield와 같은 계산 — 상한 없음)
  shieldAdd?: number;
  bleedTick?: number;
  /** 특허랑이 — 상대의 보호막에 다 막혀 출혈이 걸리지 않는다 */
  bleedBlocked?: boolean;
  // 카드 강화 — 디자인어 Lv.Max의 기술 회피(%)
  evadePct?: number;
  // 카드 강화 — 내 회복에 걸린 회복 효율 감소(%) · 특허랑이 Lv.6+가 상대에게 거는 회복 효율 감소(%) · 특허랑이 Lv.Max의 이로운 효과 제거
  healCut?: number;
  oppHealCut?: number;
  purge?: boolean;
  // 카드 강화 — Lv.Max의 별도 배수(1이면 없음). 위 효과량에는 이미 곱해져 있다
  over?: number;
  /** 도토리 카드 — 내 기술 효과 배수(1 + %) · 특허랑이 공격 피해 % · 덜어 낸 뒤의 효과 감소 */
  acornFactor?: number;
  acornAttack?: number;
  divisorAfter?: number;
}

/** 카드 강화 — 이 편의 이 카드의 Lv.Max 별도 배수(Max가 아니거나 강화 판이 아니면 1). 서버 applyEnhanceEffect와 같은 함수. */
export function overMultiplierOf(gameState: ClientGameState, team: SideId, animal: Animal): number {
  return gameState.enhance ? enhanceOverMultiplier(animal, gameState.teams[team].exp[animal]) : 1;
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
 * 카드 강화 — 특허랑이 공격 하나가 대상의 **체력으로 가는 피해**(서버 acornHit의 landed와 같은 순서): 대상의 피해 감소(내 관통만큼 덜어 냄)
 * → 다음 공격 −% → 보호막(내 보호막 무시만큼 통과). 남은 체력에서 자르기 전의 값이다. 끝내는 수 판정과 출혈 미리보기가 함께 쓴다.
 * shortcut: 추가 발동(확률)은 넣지 않는다.
 */
export function landedDamage(gameState: ClientGameState, team: SideId, foe: SideId, raw: number): number {
  const hp = gameState.teams[foe]?.hp ?? 0;
  const as = acornStats(gameState, team);
  const va = acornSideOf(gameState, foe);
  const vs = acornStats(gameState, foe);
  const guard = vs.guard + (va && va.firstHitTurn !== gameState.turn ? vs.guardFirst : 0) + (hp <= acornHpPct(gameState, 30) ? vs.guardLow : 0);
  let dmg = Math.round(raw * (1 - (Math.min(ACORN_CAPS.guard, guard) * (1 - Math.min(100, as.pierce) / 100)) / 100));
  if (va && va.ward > 0) dmg = Math.round(dmg * (1 - va.ward / 100));
  const shield = gameState.enhance?.shield?.[foe] ?? 0;
  if (shield > 0 && dmg > 0) dmg -= Math.min(shield, Math.round(dmg * (1 - Math.min(100, as.shieldPierce) / 100)));
  return dmg;
}

/** 도토리 카드의 내 기술 효과 배수 — 강화전 팀전은 팀전 전용 카드의 몫까지(서버 applyEnhanceEffect의 skillF) */
function skillFactor(gameState: ClientGameState, team: SideId, to: SideId): number {
  return acornSkillFactor(gameState, team) + squadSkillPct(gameState, team, to, squadCardsOf(gameState, team)) / 100;
}

/** 카드 강화 — 특허랑이 공격 하나가 그 대상에게 가는 원래 피해(보호막 · 피해 감소 전): 표 × 배율 × Max 별도 배수 × 도토리 기술 % ÷ 효과 감소, 그 위에 대상별 공격 % */
export function enhanceTigerRawOn(gameState: ClientGameState, team: SideId, foe: SideId): number {
  const me = gameState.teams[team];
  const level = levelOf(gameState, team, 'tiger');
  const raw0 = enhanceAmount(
    enhanceValue('tiger', level),
    me.pendingMultiplier * overMultiplierOf(gameState, team, 'tiger') * skillFactor(gameState, team, team),
    acornDivisor(gameState, team, enhanceDivisorOf(gameState, team)),
  );
  return Math.round(raw0 * (1 + acornAttackPct(gameState, team, foe) / 100));
}

/**
 * 대상 고르기의 미리보기(정보 카드 위에 뜨는 줄 — docs/OPPONENT_CARDS_ROADMAP.md R10) — 이 기술을 그 사람에게 쓰면 어떻게 되는가.
 * 특허랑이: 체력 hp → hpAfter(보호막 · 피해 감소를 지난 피해, 체력에서 자른 값 — 서버 acornHit과 같은 순서), shieldHit = 보호막이 받아 낼 양.
 * 디자인어(강화 Lv.6+): 그 사람의 배율 multBefore → multAfter. 확률 효과(추가 발동 · 회피 · 쓰러짐 방지)는 넣지 않는다.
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
  return { hp, hpAfter: hp + p.myHpDelta, shieldAdd: p.shieldAdd };
}
export function targetPreview(gameState: ClientGameState, team: SideId, animal: 'tiger' | 'mermaid', foe: SideId): TargetPreview {
  const target = gameState.teams[foe];
  const hp = Math.max(0, target?.hp ?? 0);
  if (!target) return { hp };
  const level = levelOf(gameState, team, animal);
  if (animal === 'mermaid') {
    const before = target.pendingMultiplier;
    return { hp, multBefore: before, multAfter: gameState.enhance ? enhanceOppMultiplierAfter(before, level) : before };
  }
  if (gameState.enhance) {
    const raw = enhanceTigerRawOn(gameState, team, foe);
    const landed = landedDamage(gameState, team, foe, raw);
    const shield = gameState.enhance.shield?.[foe] ?? 0;
    // 보호막이 받아 낸 양 — 보호막에 닿기 전의 피해에서 체력으로 간 몫을 뺀 것(보호막만큼까지)
    const beforeShield = landedDamage({ ...gameState, enhance: { ...gameState.enhance, shield: {} } }, team, foe, raw);
    return { hp, hpAfter: Math.max(0, hp - landed), shieldHit: Math.min(shield, Math.max(0, beforeShield - landed)) };
  }
  // 일반 판 — 레벨 × 배율만큼 빼앗는다(가진 만큼만)
  const amount = level * gameState.teams[team].pendingMultiplier;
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
  // 카드 강화 판 — 쿨타임 중인 카드로는 끝낼 수 없다. 효과는 레벨 표 × 배율이다(previewSkill과 같은 계산 — 특허랑이는 깎기만 한다).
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
    // 대상마다 서버 acornHit과 같은 순서로 센다 — 도토리 기술 % · 공격 % → 대상의 피해 감소(관통만큼 덜어 냄) · 다음 공격 −% → 보호막.
    // 이것을 빼면 도토리 공격 카드로 끝낼 수 있는데 빨간 빛이 안 뜨고, 보호막에 막히는데 뜬다(2026-11-07).
    // shortcut: 추가 발동 · 쓰러짐 방지(확률)는 넣지 않는다, 확률을 화면에 보이게 되면 다시 볼 것.
    const targets = opponentsOf(gameState, team).filter(foe => {
      const hp = gameState.teams[foe]?.hp ?? 0;
      return hp <= landedDamage(gameState, team, foe, enhanceTigerRawOn(gameState, team, foe));
    });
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

function dotRoom(add: number, current: number | undefined, cap: number): number {
  return Math.max(0, Math.min(add, cap - (current ?? 0)));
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

  // 카드 강화 판 — 서버 engine/skills.ts의 applyEnhanceEffect와 같은 공식(5차 표 — 배율은 장수 · 즉시 회복 · 공격력에만, 특허랑이는 깎기만)
  if (gameState.enhance) {
    // 서버와 같은 계산 — 기본값 × 배율 × Max 별도 배수 ÷ 나눗셈(상대 디자인어 Lv.Max), 반올림. 디자인어 자신은 나누지도 곱하지도 않는다.
    const divisor = animal === 'mermaid' ? 1 : enhanceDivisorOf(gameState, team);
    // 디자인어는 Max 별도 배수를 곱하지 않고 배율에 더한다(enhanceMermaidAfter)
    const over = overMultiplierOf(gameState, team, animal);
    // 도토리 카드 — 내 기술 효과 %(배율 위에 더하는 몫) · 효과 감소 덜어 내기 · 특허랑이 공격 피해 %(서버 applyEnhanceEffect와 같은 계산)
    const acornF = animal === 'mermaid' ? 1 : skillFactor(gameState, team, to);
    const divEff = animal === 'mermaid' ? 1 : acornDivisor(gameState, team, divisor);
    const amount = (base: number) => enhanceAmount(base, mult * over * acornF, divEff);
    const foesA = opponentsOf(gameState, team);
    const atkPct = animal === 'tiger' ? acornAttackPct(gameState, team, foesA.length === 1 ? foesA[0] : undefined) : 0;
    const value = Math.round(amount(enhanceValue(animal, level)) * (1 + atkPct / 100));
    const ac = acornStats(gameState, team);
    // 상대 특허랑이가 나에게 건 회복 효율 감소 — 상표토끼의 회복에만 든다
    const healCut = animal === 'rabbit' ? enhanceHealCutOf(gameState, to) : 0;
    // 상대가 하나뿐이면(혼자 놀기 1:1) 그 상대에게 걸린 것을 빼고 보인다. 여럿이면 대상이 정해지기 전이라 표의 값 그대로다
    const foes = opponentsOf(gameState, team);
    const soleFoe = foes.length === 1 ? foes[0] : undefined;
    if (animal === 'sheep') extraDraws = value;
    // 섬멸전은 목표 체력까지만 오른다(서버 capHeal과 같다)
    else if (animal === 'rabbit') myHpDelta = capHeal(gameState, gameState.teams[to]?.hp ?? 0, enhanceHealAfterCut(value, healCut));
    else if (animal === 'tiger') {
      // 상대가 하나뿐이면 그 상대가 가진 만큼으로 자른다. 여럿이면 대상이 정해지기 전이라 "최대"로 보인다.
      oppHpIsMax = soleFoe === undefined;
      oppHpDelta = -(oppHpIsMax ? value : Math.min(value, Math.max(0, gameState.teams[soleFoe!]?.hp ?? 0)));
    } else multiplierAfter = enhanceMermaidAfter(gameState.teams[to].pendingMultiplier, level, over);
    const sheep = animal === 'sheep';
    const oppDivisor = animal === 'mermaid' ? enhanceMermaidDivide(level) : 1;
    const myRegen = gameState.enhance.regen?.[to];
    const foeBleed = soleFoe !== undefined ? gameState.enhance.bleed?.[soleFoe] : undefined;
    const bleedBase = animal !== 'tiger' ? 0 : soleFoe !== undefined ? landedDamage(gameState, team, soleFoe, value) : value;
    return {
      animal, level, myHpDelta, oppHpDelta, extraDraws, multiplierAfter, oppHpIsMax, divisor, over,
      acornFactor: acornF, acornAttack: atkPct, divisorAfter: divEff,
      randomExp: sheep ? enhanceSheepExp(level) * enhanceSheepExpStack(level) : 0,
      randomExpStack: sheep ? enhanceSheepExpStack(level) : 1,
      oppMultiplierDivide: animal === 'mermaid' ? enhanceMermaidOppDivide(level) : 1,
      oppDivisor,
      // 다시 걸면 턴을 더하고 최대 5턴 — 상대가 하나뿐이면 이미 걸린 턴을 넣어 실제로 남을 턴을 보인다
      oppDivisorTurns: oppDivisor > 1
        ? Math.min(ENHANCE_DIVISOR_MAX_TURNS, enhanceMermaidDivideTurns(level) + (soleFoe !== undefined && (gameState.enhance.divisors?.[soleFoe] ?? 1) > 1 ? (gameState.enhance.divisorTurns?.[soleFoe] ?? 0) : 0))
        : 0,
      cooldownCut: sheep ? enhanceSheepCooldownCut(level) : 0,
      cooldownCards: sheep ? enhanceSheepCooldownCards(level) : 0,
      cleanse: animal === 'rabbit' ? enhanceRabbitCleanse(level) : 0,
      // 지속 회복은 최대 20턴 · 출혈은 최대 40턴 — 서버처럼 이미 걸린 턴을 빼고 더해질 만큼만(꽉 찼으면 0이라 문구가 빠진다)
      regenTurns: animal === 'rabbit' ? dotRoom(enhanceRabbitRegenTurns(level) + ac.regenTurns, myRegen?.turns, ENHANCE_REGEN_MAX_TURNS + ac.regenCap) : 0,
      bleedTurns: animal === 'tiger' && bleedBase > 0 ? dotRoom(enhanceTigerBleedTurns(level) + ac.bleedTurns, foeBleed?.turns, ENHANCE_BLEED_MAX_TURNS) : 0,
      regenTick: animal === 'rabbit' ? acornRegenAmount(enhanceDotTick(value), ac) : 0,
      // 서버와 같은 기준 — 실제로 오를 체력(myHpDelta — 회복 감소 · 섬멸전 상한 뒤)이 아니라 회복량(value). 체력이 가득 차도 보호막은 생긴다.
      // 섬멸전은 보호막도 목표 체력까지만 찬다(서버 addShield)
      shieldAdd: animal === 'rabbit'
        ? Math.min(
            // 상대 특허랑이의 도토리 카드가 건 보호막 획득 감소 — 서버 addShield와 같은 함수 · 같은 반올림 순서
            enhanceShieldAfterCut(Math.round((value * (enhanceRabbitShieldPct(level) + ac.healShield)) / 100), enhanceShieldCutOf(gameState, to)),
            Math.max(0, hpCapOf(gameState) - (gameState.enhance.shield?.[to] ?? 0)),
          )
        : 0,
      // 출혈은 체력에 든 피해의 50%(서버 — 보호막 등을 지난 값). 상대가 하나면 그 상대의 보호막까지 빼고, 여럿이면 대상이 정해지기 전이라 공격력 그대로(최대)
      bleedTick: animal === 'tiger' && bleedBase > 0 ? acornBleedAmount(enhanceDotTick(bleedBase), ac.bleed, ac.bleedFlat) : 0,
      bleedBlocked: animal === 'tiger' && bleedBase <= 0,
      evadePct: animal === 'mermaid' ? enhanceMermaidEvadePct(level) : 0,
      healCut,
      oppHealCut: animal === 'tiger' ? enhanceTigerHealCut(level) : 0,
      purge: animal === 'tiger' && enhanceTigerPurges(level),
    };
  }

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
