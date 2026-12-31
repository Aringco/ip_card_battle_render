import { useState } from 'react';
import type { Animal, TreeCard } from 'shared';
import { ANIMALS } from 'shared';

const levelsOf = (cards: Record<Animal, TreeCard> | undefined): Record<Animal, number> =>
  Object.fromEntries(ANIMALS.map(a => [a, cards?.[a].reached ?? 1])) as Record<Animal, number>;

/**
 * 화면에 드러난 카드의 칸(TreeCard.reached) — 연출이 도는 동안(settling)은 예전 값을 붙들고 있다가 끝나면 따라간다.
 * 연출 도중에 고른 것(growthUpdate)은 상태에 곧바로 보이고, 그 연출에서 새로 오른 레벨만 가려진다.
 */
export function useLevelOf(cards: Record<Animal, TreeCard> | undefined, settling: boolean): Record<Animal, number> {
  const [seen, setSeen] = useState(() => levelsOf(cards));
  // 렌더 도중 보정 — 이펙트로 따라가면 연출이 끝난 첫 화면에 옛 값이 한 번 비친다
  if (!settling && cards && ANIMALS.some(a => cards[a].reached !== seen[a])) setSeen(levelsOf(cards));
  return seen;
}
