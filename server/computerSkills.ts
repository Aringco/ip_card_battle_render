import { eligibleAnimals, levelOf } from './engine/skills';
import { alliesOf, enhanceHealAfterCut, enhanceHealCutOf, estimateAttack, losesAtZero, needsTarget, opponentsOf, rabbitPlan, sheepPlan, targetSpec, winsByReach } from 'shared';
import type { Animal, GameState, SideId, Team } from 'shared';

/**
 * 싱글 모드 컴퓨터의 행동 선택 — 기본은 무작위지만, 지금 당장 이길 수 있는 수(상표토끼로
 * 체력이 WIN_HP에 닿거나 특허랑이로 상대를 0으로 만드는 경우)가 있으면 그걸 최우선으로
 * 고른다. 그 외에는 완전히 무작위라 사람 상대처럼 실수도 한다.
 */
export function pickComputerSkill(state: GameState, team: Team): Animal | null {
  const options = eligibleAnimals(state, team);
  if (options.length === 0) return null;

  const opponent: Team = team === 'A' ? 'B' : 'A';
  const me = state.teams[team];
  const foe = state.teams[opponent];
  const winHp = state.settings.targetScore * 2;

  for (const animal of options) {
    if (animal === 'sheep' || animal === 'mermaid') continue;
    const amount = levelOf(state, team, animal) * state.teams[team].pendingMultiplier;
    if (animal === 'rabbit' && me.hp + amount >= winHp) return animal;
    if (animal === 'tiger' && amount >= foe.hp) return animal;
  }

  return options[Math.floor(Math.random() * options.length)];
}

/** 실용신양의 장수 · 경험치 하나를 체력 몇으로 치는가 — 장수(3 ~ 16)만 보면 봇이 실용신양을 거의 고르지 않는다 */
const SHEEP_WORTH = 5;

/**
 * 혼자 놀기 '카드 강화'의 컴퓨터 — 판을 끝낼 수 있으면 그것부터(특허랑이로 0 · 상표토끼로 승리선), 아니면 "지금 얻는 값"이
 * 가장 큰 카드를 고르되 매번 조금씩 흔들어(×0.7~1.3) 사람처럼 실수도 한다. 배율이 걸려 있지 않을 때는 가끔 디자인어로
 * 다음 수를 키운다. 쓸 것이 없으면 넘긴다(null).
 */
export function pickEnhanceComputerSkill(state: GameState, side: SideId, foeOverride?: SideId): Animal | null {
  const options = eligibleAnimals(state, side);
  if (options.length === 0) return null;
  // 개인전은 노릴 상대를 부르는 쪽이 정해 넘긴다(pickTarget) — 팀전 1:1은 상대가 하나뿐이다
  const foe = foeOverride ?? opponentsOf(state, side)[0];
  if (foe === undefined) return null;
  const me = state.teams[side];
  const foeHp = state.teams[foe]?.hp ?? 0;
  const mult = me.pendingMultiplier;
  const winHp = state.settings.targetScore * 2;
  // 숫자는 엔진과 같은 계산(shared/skillPower.ts) — 확률(치명 · 회피)은 뺀 값이다
  const rabbitHeal = () => enhanceHealAfterCut(rabbitPlan(state, side).heal, enhanceHealCutOf(state, side));

  if (options.includes('tiger') && losesAtZero(state) && estimateAttack(state, side, foe).hpAfter <= 0) return 'tiger';
  if (options.includes('rabbit') && winsByReach(state) && me.hp + rabbitHeal() >= winHp) return 'rabbit';
  if (options.includes('mermaid') && mult === 1 && options.length > 1 && Math.random() < 0.35) return 'mermaid';

  const gain = (a: Animal): number => {
    if (a === 'tiger') return foeHp - estimateAttack(state, side, foe).hpAfter;
    if (a === 'rabbit') return rabbitHeal();
    if (a === 'sheep') { const p = sheepPlan(state, side); return (p.draws + p.exp) * SHEEP_WORTH; }
    return mult === 1 ? SHEEP_WORTH : 0;              // 디자인어 — 이미 걸려 있으면 굳이 쓰지 않는다
  };
  let best: Animal = options[0];
  let bestScore = -Infinity;
  for (const a of options) {
    const score = gain(a) * (0.7 + Math.random() * 0.6);
    if (score > bestScore) { best = a; bestScore = score; }
  }
  return best;
}

// ─── 혼자 놀기 봇(개인전) — shared/bots.ts의 난이도 ─────────────────────────────

/** 이 편이 지금 특허랑이로 그 사람을 0으로 만들 수 있는가(확률 효과는 빼고 본다) */
function canKill(state: GameState, side: SideId, foe: SideId): boolean {
  if (state.enhance) return estimateAttack(state, side, foe).hpAfter <= 0;
  return levelOf(state, side, 'tiger') * state.teams[side].pendingMultiplier >= state.teams[foe].hp;
}

/**
 * 노릴 상대(보통 · 어려움의 롤아웃) — 특허랑이로 지금 끝낼 수 있는 사람이 있으면 그중 체력이 가장 높은 사람(순위를 가장 크게 바꾼다),
 * 아니면 1위(체력이 가장 높은 사람). 디자인어(상대 배율 나누기)는 배율이 가장 큰 사람, 같으면 1위.
 */
export function pickTarget(state: GameState, side: SideId, animal: Animal): SideId | undefined {
  if (!needsTarget(state, animal, side)) return undefined;
  const foes = opponentsOf(state, side);
  if (foes.length === 0) return undefined;
  const hp = (s: SideId) => state.teams[s]?.hp ?? 0;
  const leader = foes.reduce((a, b) => (hp(b) > hp(a) ? b : a));
  if (animal === 'tiger') {
    const killable = losesAtZero(state) ? foes.filter(f => canKill(state, side, f)) : [];
    return killable.length ? killable.reduce((a, b) => (hp(b) > hp(a) ? b : a)) : leader;
  }
  const mult = (s: SideId) => state.teams[s]?.pendingMultiplier ?? 1;
  return foes.reduce((a, b) => (mult(b) > mult(a) || (mult(b) === mult(a) && hp(b) > hp(a)) ? b : a));
}

export interface BotSkillPick { animal: Animal; target?: SideId; ally?: SideId }

/**
 * 강화전 팀전 — 이로운 기술을 받을 아군(docs/TEAM_ENHANCE_ROADMAP.md §9). 팀전이 아니거나 고를 아군이 없으면 undefined(= 나 자신).
 * - 상표토끼: 이 회복으로 승리선에 닿는 아군(게이지 +1 — 그중 체력이 높은 사람) › 체력이 가장 낮은 아군(쓰러지기 직전부터)
 * - 실용신양 · 디자인어: 차례가 가장 먼저 오는 아군(다음 차례에 쓰이는 효과다 — 내 다음 차례는 한 바퀴 뒤)
 */
export function pickAlly(state: GameState, side: SideId, animal: Animal): SideId | undefined {
  if (!state.squads || !targetSpec(state, animal, side).ally) return undefined;
  const allies = alliesOf(state, side);
  if (allies.length <= 1) return undefined;
  const hp = (s: SideId) => state.teams[s]?.hp ?? 0;
  if (animal === 'rabbit') {
    const winHp = state.settings.targetScore * 2;
    const heal = rabbitPlan(state, side).heal;
    const reach = winsByReach(state) ? allies.filter(s => hp(s) + enhanceHealAfterCut(heal, enhanceHealCutOf(state, s)) >= winHp) : [];
    if (reach.length) return reach.reduce((a, b) => (hp(b) > hp(a) ? b : a));
    return allies.reduce((a, b) => (hp(b) < hp(a) ? b : a));
  }
  const order = state.turnOrder;
  const at = order.indexOf(side);
  for (let i = 1; i < order.length; i++) {
    const s = order[(at + i) % order.length];
    if (s !== side && allies.includes(s)) return s;
  }
  return undefined;
}

/**
 * 보통 — 개인전 판단. 강화 판은 pickEnhanceComputerSkill(노릴 상대는 pickTarget), 일반 판은 "끝낼 수 있으면 끝내기, 아니면 무작위"
 * (팀전 pickComputerSkill과 같은 성격 — 그 함수는 상대를 뒤집어 구하는 팀전 전용이라 따로 둔다). 쓸 것이 없으면 null(턴 마치기).
 */
export function pickIndividualSkill(state: GameState, side: SideId, rng: () => number = Math.random): BotSkillPick | null {
  const options = eligibleAnimals(state, side);
  if (options.length === 0) return null;
  if (state.enhance) {
    // 강화전 팀전 — 상표토끼로 아군을 승리선에 올릴 수 있으면(게이지 +1) 그것부터
    if (state.squads && options.includes('rabbit') && winsByReach(state)) {
      const ally = pickAlly(state, side, 'rabbit');
      const winHp = state.settings.targetScore * 2;
      if (ally !== undefined && ally !== side && (state.teams[ally]?.hp ?? 0) + enhanceHealAfterCut(rabbitPlan(state, side, { ally }).heal, enhanceHealCutOf(state, ally)) >= winHp) {
        return { animal: 'rabbit', ally };
      }
    }
    const animal = pickEnhanceComputerSkill(state, side, pickTarget(state, side, 'tiger'));
    return animal === null ? null : { animal, target: pickTarget(state, side, animal), ally: pickAlly(state, side, animal) };
  }
  const me = state.teams[side];
  const winHp = state.settings.targetScore * 2;
  if (options.includes('tiger') && losesAtZero(state)) {
    const target = pickTarget(state, side, 'tiger');
    if (target !== undefined && canKill(state, side, target)) return { animal: 'tiger', target };
  }
  if (options.includes('rabbit') && winsByReach(state) && me.hp + levelOf(state, side, 'rabbit') * me.pendingMultiplier >= winHp) {
    return { animal: 'rabbit' };
  }
  const animal = options[Math.floor(rng() * options.length)];
  return { animal, target: pickTarget(state, side, animal) };
}

/** 쉬움 — 쓸 수 있는 기술 중 무작위, 노릴 상대도 무작위, 넷에 하나는 그냥 넘긴다 */
export function pickEasySkill(state: GameState, side: SideId, rng: () => number = Math.random): BotSkillPick | null {
  const options = eligibleAnimals(state, side);
  if (options.length === 0 || rng() < 0.25) return null;
  const animal = options[Math.floor(rng() * options.length)];
  if (!needsTarget(state, animal, side)) return { animal };
  const foes = opponentsOf(state, side);
  return foes.length ? { animal, target: foes[Math.floor(rng() * foes.length)] } : null;
}
