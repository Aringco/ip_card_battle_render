import type { Animal, GameEvent, GameState, SideId, TreeCardId } from 'shared';
import type { RNG } from './places';

// 스킬 트리의 흐름 — 레벨이 오른 것을 알아채고, 고를 것을 줄에 쌓고, 고르고, 토큰을 쓴다. 규칙은 docs/SKILL_TREE_CONCEPT.md §2.

/** 모든 편 · 카드의 경험치를 처리한 칸(reached)과 견줘 오른 만큼 처리한다. from 'sheep'은 방금 실용신양으로 오른 것이다 */
export function syncGrowth(state: GameState, rng: RNG, from?: { side: SideId; hone: number; wide: boolean }): GameEvent[] {
  throw new Error('아직 만들지 않았다' + state.turn + rng() + from?.side);
}
export function pickGrowth(state: GameState, side: SideId, animal: Animal, id: TreeCardId, rng: RNG, auto = false): GameEvent[] {
  throw new Error('아직 만들지 않았다' + state.turn + side + animal + id + rng() + auto);
}
export function spendToken(state: GameState, side: SideId, animal: Animal, use: 'reroll' | 'boost', rng: RNG): GameEvent[] {
  throw new Error('아직 만들지 않았다' + state.turn + side + animal + use + rng());
}
/** 대신 고르기 — 지금 줄에 있는 것을 모두(봇 · 시뮬레이션) 또는 기한이 지난 것만(차례가 끝날 때) */
export function autoPickGrowth(state: GameState, side: SideId, rng: RNG, which: 'all' | 'due'): GameEvent[] {
  throw new Error('아직 만들지 않았다' + state.turn + side + rng() + which);
}
