import {
  TREE_BASE_STEP, TREE_BASIC, TREE_CARDS, animalOfTree, autoPickOf, canRerollTree, drawTreeOptions, emptyTreeSide,
  treeCard, treeCardsOf, treePendingAt, treeStepPct,
} from 'shared';
import type { Animal, TreeCard, TreeCardId, TreeKind } from 'shared';

// 스킬 트리의 카드 목록 · 후보 뽑기 · 대신 고르기(shared/skillTree.ts) — 규칙은 docs/SKILL_TREE_CONCEPT.md §2-2 · §2-3 · §11-1

const ANIMALS: Animal[] = ['sheep', 'rabbit', 'mermaid', 'tiger'];
const KINDS: TreeKind[] = ['level', 'rare', 'legend'];

function seeded(seed = 1): () => number {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
function cardWith(picks: TreeCard['picks'] = {}, kind?: TreeKind, options: TreeCardId[] = []): TreeCard {
  const card = emptyTreeSide(true).cards.tiger;
  card.picks = picks;
  if (kind) {
    card.queue = [{ kind, level: 2, size: 3, due: 2 }];
    card.offer = { options, left: 1, taken: 0, seen: [...options] };
    card.tokens = 1;
  }
  return card;
}

describe('카드 목록 56장', () => {
  it('카드마다 레벨업 6 · 희귀 5 · 전설 3장이고 id가 겹치지 않는다', () => {
    expect(TREE_CARDS).toHaveLength(56);
    expect(new Set(TREE_CARDS.map(c => c.id)).size).toBe(56);
    for (const a of ANIMALS) expect(KINDS.map(k => treeCardsOf(a, k).length)).toEqual([6, 5, 3]);
  });

  it('needs · fits · grants는 같은 동물의 레벨업 카드다', () => {
    for (const c of TREE_CARDS) {
      expect(treeCard(c.id)).toBe(c);
      expect(c.animal).toBe(animalOfTree(c.id));
      for (const id of [c.needs, c.grants, ...(c.fits ?? [])]) {
        if (id) expect([treeCard(id).animal, treeCard(id).kind]).toEqual([c.animal, 'level']);
      }
      // 조건 · 함께 주는 것은 레벨업 / 희귀 · 전설로 갈린다
      if (c.needs) expect(c.kind).toBe('level');
      if (c.grants || c.fits) expect(c.kind).not.toBe('level');
    }
  });

  it('기본 능력만 끝없이 고르고 희귀 · 전설은 한 번뿐이다. 문구는 상수에서 읽는다', () => {
    const basics = Object.values(TREE_BASIC);
    for (const c of TREE_CARDS) {
      expect(c.max === Infinity).toBe(basics.includes(c.id));
      if (c.kind !== 'level') expect(c.max).toBe(1);
      expect(c.name + c.text + (c.cost ?? '')).not.toMatch(/undefined|NaN|\.\d{3}/);
    }
    expect(treeCard('T0').text).toBe('피해 +18 (실버 +36 · 골드 +54)');
    expect(treeCard('M0').text).toBe('증폭 +10%p (실버 +20%p · 골드 +30%p)');
    expect(treeCard('S0').text).toBe('추가 뽑기와 경험치 +30% (실버 +40% · 골드 +50%)');
    expect(treeCard('RL1').text).toBe('회복 ×1.8');
    expect(treeCard('RL2').cost).toBe('회복 −30%');
  });
});

describe('언제 무엇을 고르나', () => {
  it('treePendingAt이 §2-3 표와 같다', () => {
    const at = (a: Animal, kind: TreeKind) => Array.from({ length: a === 'sheep' || a === 'rabbit' ? 10 : 6 }, (_, i) => i + 2).filter(l => treePendingAt(a, l) === kind);
    for (const a of ['sheep', 'rabbit'] as Animal[]) expect(KINDS.map(k => at(a, k))).toEqual([[2, 3, 5, 6, 7, 9, 10], [4, 8], [11]]);
    for (const a of ['mermaid', 'tiger'] as Animal[]) expect(KINDS.map(k => at(a, k))).toEqual([[2, 4, 6], [3, 5], [7]]);
  });

  it('treeStepPct는 그 레벨의 등급을 따르고 Max에서는 골드 값이다', () => {
    const t = TREE_BASE_STEP.tiger;
    expect([2, 4, 6, 7].map(l => treeStepPct('tiger', l))).toEqual([t.bronze, t.silver, t.gold, t.gold]);
    const r = TREE_BASE_STEP.rabbit;
    expect([3, 4, 8, 11].map(l => treeStepPct('rabbit', l))).toEqual([r.bronze, r.silver, r.gold, r.gold]);
  });
});

describe('후보 뽑기', () => {
  it('셋은 서로 다르고, 조건을 갖추지 못했거나 최대 단계인 것은 나오지 않는다', () => {
    const rng = seeded();
    const bare = new Set<TreeCardId>();
    const grown = new Set<TreeCardId>();
    for (let i = 0; i < 500; i++) {
      const a = drawTreeOptions(cardWith(), 'tiger', { kind: 'level', size: 3 }, rng);
      const b = drawTreeOptions(cardWith({ T2: 1, T1: 3 }), 'tiger', { kind: 'level', size: 3 }, rng);
      expect([new Set(a).size, new Set(b).size]).toEqual([3, 3]);
      a.forEach(id => bare.add(id));
      b.forEach(id => grown.add(id));
    }
    expect([...bare].sort()).toEqual(['T0', 'T1', 'T10', 'T2', 'T6']);
    expect([...grown].sort()).toEqual(['T0', 'T10', 'T3', 'T6']);
  });

  it('이미 고른 것 · 이어지는 것은 두 배 잘 나온다', () => {
    const rng = seeded(7);
    const n: Partial<Record<TreeCardId, number>> = {};
    // 나올 수 있는 것: T0 · T10(1) · T3(이어짐 2) · T6(고름 2) · T1(1) → 무게 합 7
    const card = cardWith({ T2: 1, T6: 1 });
    for (let i = 0; i < 14000; i++) {
      const [id] = drawTreeOptions(card, 'tiger', { kind: 'level', size: 1 }, rng);
      n[id] = (n[id] ?? 0) + 1;
    }
    for (const id of ['T0', 'T1', 'T10'] as TreeCardId[]) expect(Math.abs(n[id]! / 14000 - 1 / 7)).toBeLessThan(0.02);
    for (const id of ['T3', 'T6'] as TreeCardId[]) expect(Math.abs(n[id]! / 14000 - 2 / 7)).toBeLessThan(0.02);
  });

  it('희귀의 첫 칸은 가진 효과와 어울리는 것이고, 가진 희귀는 나오지 않는다', () => {
    const rng = seeded(3);
    const first = new Set<TreeCardId>();
    const free = new Set<TreeCardId>();
    for (let i = 0; i < 200; i++) {
      const got = drawTreeOptions(cardWith({ T2: 1, TR1: 1 }), 'tiger', { kind: 'rare', size: 3 }, rng);
      expect(new Set(got).size).toBe(3);
      expect(got).not.toContain('TR1');
      first.add(got[0]);
      free.add(drawTreeOptions(cardWith(), 'tiger', { kind: 'rare', size: 3 }, rng)[0]);
    }
    expect([...first]).toEqual(['TR2']);
    expect(free.size).toBe(5); // 어울리는 것이 없으면 전체에서
  });

  it('풀이 모자라면 있는 만큼만, rng가 1에 닿아도 빈칸이 없다', () => {
    expect(drawTreeOptions(cardWith({ TL1: 1 }), 'tiger', { kind: 'legend', size: 3 }, seeded()).sort()).toEqual(['TL2', 'TL3']);
    expect(drawTreeOptions(cardWith(), 'tiger', { kind: 'level', size: 4 }, () => 1)).toHaveLength(4);
  });
});

describe('다시 뽑기', () => {
  it('처음 보는 것을 먼저 쓰고, 모자라면 보인 것으로 채운다', () => {
    const rng = seeded(5);
    for (let i = 0; i < 100; i++) {
      const got = drawTreeOptions(cardWith({}, 'rare', ['TR1', 'TR2', 'TR4']), 'tiger', { kind: 'rare', size: 3 }, rng, ['TR1', 'TR2', 'TR4']);
      expect(got.slice(0, 2).sort()).toEqual(['TR11', 'TR6']);
      expect(['TR1', 'TR2', 'TR4']).toContain(got[2]);
    }
  });

  it('모두 보인 뒤에도 지금 보이는 셋이 그대로 나오지 않는다', () => {
    const rng = seeded(9);
    const card = cardWith({}, 'rare', ['TR1', 'TR2', 'TR4']);
    for (let i = 0; i < 100; i++) {
      const got = drawTreeOptions(card, 'tiger', { kind: 'rare', size: 3 }, rng, ['TR1', 'TR2', 'TR4', 'TR6', 'TR11']);
      expect(got.slice(0, 2).sort()).toEqual(['TR11', 'TR6']);
    }
  });

  it('토큰 · 후보 · 고르지 않음 · 새로 나올 것이 모두 있어야 한다. 전설 셋이면 못 한다', () => {
    const level = () => cardWith({}, 'level', ['T0', 'T1', 'T2']);
    expect(canRerollTree(level(), 'tiger')).toBe(true);
    expect(canRerollTree({ ...level(), tokens: 0 }, 'tiger')).toBe(false);
    expect(canRerollTree({ ...level(), offer: null }, 'tiger')).toBe(false);
    const taken = level();
    taken.offer!.taken = 1;
    expect(canRerollTree(taken, 'tiger')).toBe(false);
    expect(canRerollTree(cardWith({}, 'legend', ['TL1', 'TL2', 'TL3']), 'tiger')).toBe(false);
  });
});

describe('대신 고르기', () => {
  const picked = (picks: TreeCard['picks'], kind: TreeKind, options: TreeCardId[]) => {
    const rng = seeded(11);
    const card = cardWith(picks, kind, options);
    return [...new Set(Array.from({ length: 100 }, () => autoPickOf(card, 'tiger', rng)))].sort();
  };

  it('레벨업: 가진 효과의 강화 · 이어지는 것 → 기본 능력 → 무작위', () => {
    expect(picked({ T0: 2, T2: 1, T6: 1 }, 'level', ['T0', 'T3', 'T6', 'T1'])).toEqual(['T3', 'T6']);
    expect(picked({ T2: 1 }, 'level', ['T0', 'T1', 'T10'])).toEqual(['T0']);
    expect(picked({}, 'level', ['T1', 'T2', 'T10'])).toEqual(['T1', 'T10', 'T2']);
  });

  it('희귀: 어울리는 것 → 무작위, 전설: 무작위', () => {
    expect(picked({ T1: 1 }, 'rare', ['TR1', 'TR4', 'TR11'])).toEqual(['TR4']);
    expect(picked({}, 'rare', ['TR1', 'TR4', 'TR11'])).toEqual(['TR1', 'TR11', 'TR4']);
    expect(picked({ T1: 1 }, 'legend', ['TL1', 'TL2', 'TL3'])).toEqual(['TL1', 'TL2', 'TL3']);
  });
});
