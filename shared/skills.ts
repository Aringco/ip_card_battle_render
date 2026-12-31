import type { Animal, GameState, SideId } from './types';
import type { EnhanceDot } from './enhance';
import { enhanceCooldownLeft, enhanceHealAfterCut, enhanceHealCutOf, skillLevelFor } from './enhance';
import { capHeal, opponentsOf } from './sides';

// 서버(엔진)와 화면이 **똑같이** 판단해야 하는 기술 규칙 — 양쪽에 따로 적으면 화면에는 쓸 수 있다고 나오는데 서버가 거절한다.

/** 이 편의 그 동물 기술 레벨 */
export function levelOf(state: Pick<GameState, 'teams' | 'enhance'>, side: SideId, animal: Animal): number {
  return skillLevelFor(!!state.enhance, animal, state.teams[side].exp[animal]);
}

/** 이 카드가 열렸는가 — 강화 판은 첫 경험치 한 칸을 채워야 열리고(방 설정 cardUnlock) 다시 잠기지 않는다. 일반 판은 언제나 참 */
export function cardOpen(state: Pick<GameState, 'teams' | 'enhance'>, side: SideId, animal: Animal): boolean {
  return !state.enhance || state.enhance.tree[side].cards[animal].opened || levelOf(state, side, animal) >= 2;
}

/** 지금 이 카드를 쓸 수 있는가 — 레벨 · 카드 잠금 · 카드 강화 쿨타임. 서버의 고를 수 있는 기술 · 화면의 기술 카드 · "고를 게 없으면 자동 패스"가 모두 이것이다. */
export function canUseSkill(state: GameState, side: SideId, animal: Animal): boolean {
  // 강화전 팀전 — 적이 모두 쉬고 있으면 특허랑이를 쓸 곳이 없다
  if (state.squads && animal === 'tiger' && opponentsOf(state, side).length === 0) return false;
  return levelOf(state, side, animal) > 0 && cardOpen(state, side, animal) && enhanceCooldownLeft(state, side, animal) === 0;
}

/** 이번 차례 끝에 드는 지속 효과인가 — 이번 차례에 스스로 건 몫(fresh)은 빼고 센다 */
export function dotDue(dot: EnhanceDot | undefined): dot is EnhanceDot {
  return dot !== undefined && dot.turns - (dot.fresh ?? 0) > 0;
}

/** 지속 회복 한 번이 실제로 올릴 체력 — 회복 효율 감소 → 섬멸전 상한 순. hp는 (출혈이 든 뒤의) 지금 체력 */
export function regenHeal(state: Pick<GameState, 'enhance' | 'settings'>, side: SideId, dot: EnhanceDot, hp: number): number {
  return capHeal(state, hp, enhanceHealAfterCut(dot.amount, enhanceHealCutOf(state, side)));
}
