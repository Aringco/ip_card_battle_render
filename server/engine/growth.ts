import {
  ANIMALS, TREE, TREE_BASIC, TREE_TOKEN_BASE, activeSides, autoPickOf, canRerollTree, drawTreeOptions, enhanceMaxLevel, enhanceSteps,
  treeCard, treePendingAt, treeRank, treeStepPct,
} from 'shared';
import type { Animal, GameEvent, GameState, SideId, TreeCard, TreeCardId } from 'shared';
import type { RNG } from './places';

// 스킬 트리의 흐름 — 레벨이 오른 것을 알아채고, 고를 것을 줄에 쌓고, 고르고, 토큰을 쓴다. 규칙은 docs/SKILL_TREE_CONCEPT.md §2.

/** 후보 수 — 평소 셋('넓은 안목'이면 TREE.wideSize) */
const OFFER_SIZE = 3;

/** 지금 이 사람이 손댈 수 있는 카드 — 판이 끝났거나 순위가 정해졌으면 없다 */
function cardOf(state: GameState, side: SideId, animal: Animal): TreeCard | undefined {
  if (state.phase !== 'playing' || state.teams[side]?.finish) return undefined;
  return state.enhance?.tree[side]?.cards[animal];
}

/** 줄의 맨 앞 것의 후보를 뽑는다 — 이미 펼쳐져 있으면 그대로. 뽑을 것이 하나도 없는 줄은 버리고 다음 것으로 */
function openOffer(state: GameState, side: SideId, animal: Animal, rng: RNG): void {
  const tree = state.enhance!.tree[side];
  const card = tree.cards[animal];
  while (!card.offer && card.queue.length > 0) {
    const options = drawTreeOptions(card, animal, card.queue[0], rng);
    if (options.length === 0) {
      card.queue.shift();
      continue;
    }
    const picks = card.queue[0].kind === 'level' && treeRank(tree, 'SL2') > 0 ? TREE.geniusPicks : 1;
    card.offer = { options, left: Math.min(picks, options.length), taken: 0, seen: [...options] };
  }
}

/** 모든 편 · 카드의 경험치를 처리한 칸(reached)과 견줘 오른 만큼 처리한다. from은 방금 실용신양으로 경험치를 받은 사람이다 */
export function syncGrowth(state: GameState, rng: RNG, from?: { side: SideId; hone: number; wide: boolean }): GameEvent[] {
  if (!state.enhance || state.phase !== 'playing') return [];
  const events: GameEvent[] = [];
  for (const side of activeSides(state)) {
    const tree = state.enhance.tree[side];
    const sheep = from?.side === side ? from : undefined;
    for (const animal of ANIMALS) {
      const card = tree.cards[animal];
      const steps = enhanceSteps(animal, state.teams[side].exp[animal]);
      const top = Math.min(steps, enhanceMaxLevel(animal));
      if (sheep && sheep.hone > 0 && top > card.reached) tree.honed[animal] = Math.max(tree.honed[animal] ?? 0, sheep.hone);
      while (card.reached < top) {
        const level = ++card.reached;
        const kind = treePendingAt(animal, level);
        const opened = !card.opened;
        card.opened = true;
        card.tokens += 1;
        card.queue.push({ kind, level, size: kind === 'level' && sheep?.wide ? TREE.wideSize : OFFER_SIZE, due: side === state.activeTeam ? 2 : 1 });
        events.push({ type: 'growth', team: side, animal, level, kind, ...(opened ? { opened: true as const } : {}) });
      }
      // Max 뒤로는 토큰만 — 뽑기에 상한이 없어 한 번에 수천 칸이 오를 수 있으므로 이벤트는 하나로 묶는다
      if (steps > card.reached) {
        card.tokens += steps - card.reached;
        card.reached = steps;
        events.push({ type: 'growth', team: side, animal, level: steps, kind: 'token' });
      }
      openOffer(state, side, animal, rng);
    }
  }
  return events;
}

/** 지금 펼쳐진 후보 가운데 하나를 고른다 — 후보에 없으면 무시(빈 배열) */
export function pickGrowth(state: GameState, side: SideId, animal: Animal, id: TreeCardId, rng: RNG, auto = false): GameEvent[] {
  const card = cardOf(state, side, animal);
  const offer = card?.offer;
  if (!card || !offer || !offer.options.includes(id)) return [];

  const rank = (card.picks[id] = (card.picks[id] ?? 0) + 1);
  // 기본 능력의 크기는 고른 때가 아니라 고를 것이 생긴 레벨로 정한다 — 미룰수록 이득이면 안 된다
  if (id === TREE_BASIC[animal]) card.base += treeStepPct(animal, card.queue[0].level);
  const granted = treeCard(id).grants;
  const gives = granted !== undefined && !card.picks[granted];
  if (gives) card.picks[granted] = 1;

  offer.options = offer.options.filter(o => o !== id && (card.picks[o] ?? 0) < treeCard(o).max);
  offer.left -= 1;
  offer.taken += 1;
  if (offer.left <= 0 || offer.options.length === 0) {
    card.queue.shift();
    card.offer = null;
    openOffer(state, side, animal, rng);
  }
  return [{ type: 'growthPicked', team: side, animal, id, rank, ...(gives ? { granted } : {}), ...(auto ? { auto: true as const } : {}) }];
}

/** 토큰 하나를 쓴다 — 후보를 모두 새로 뽑거나(reroll) 기본 능력을 조금 올린다(boost). 쓸 수 없으면 토큰도 그대로다 */
export function spendToken(state: GameState, side: SideId, animal: Animal, use: 'reroll' | 'boost', rng: RNG): GameEvent[] {
  const card = cardOf(state, side, animal);
  if (!card || card.tokens <= 0) return [];
  if (use === 'reroll') {
    const offer = card.offer;
    if (!offer || !canRerollTree(card, animal)) return [];
    offer.options = drawTreeOptions(card, animal, card.queue[0], rng, offer.seen);
    offer.left = Math.min(offer.left, offer.options.length);
    offer.seen = [...new Set([...offer.seen, ...offer.options])];
  } else if (use === 'boost' && card.opened) {
    card.base += TREE_TOKEN_BASE;
  } else return [];
  card.tokens -= 1;
  return [{ type: 'growthToken', team: side, animal, use }];
}

/** 대신 고르기 — 지금 줄에 있는 것을 모두(봇 · 시뮬레이션) 또는 기한이 지난 것만(차례가 끝날 때) */
export function autoPickGrowth(state: GameState, side: SideId, rng: RNG, which: 'all' | 'due'): GameEvent[] {
  const events: GameEvent[] = [];
  for (const animal of ANIMALS) {
    const card = cardOf(state, side, animal);
    while (card?.offer && (which === 'all' || card.queue[0].due <= 0)) {
      const picked = pickGrowth(state, side, animal, autoPickOf(card, animal, rng), rng, true);
      if (picked.length === 0) break;
      events.push(...picked);
    }
  }
  return events;
}
