import type { Animal, SideId } from './types';
import type { EnhanceCardTier } from './enhance';

// ─── 스킬 트리 — 기술 카드 네 장을 저마다 다르게 키우는 규칙 ────────────────────────────
// 설계 전문은 docs/SKILL_TREE_CONCEPT.md. 여기에는 **무엇을 고를 수 있는가**(카드 목록 · 조건 · 후보 뽑기 · 문구)와 판에 실리는 상태가 있다.
// 고른 것이 숫자로 어떻게 드는가는 shared/skillPower.ts, 고르고 쌓는 흐름은 server/engine/growth.ts다.

/** 'level' 레벨업 카드 · 'rare' 희귀(실버 · 골드 승격) · 'legend' 전설(Max 승격) */
export type TreeKind = 'level' | 'rare' | 'legend';

export type TreeCardId =
  | 'T0' | 'T1' | 'T2' | 'T3' | 'T6' | 'T10' | 'TR1' | 'TR2' | 'TR4' | 'TR6' | 'TR11' | 'TL1' | 'TL2' | 'TL3'
  | 'R0' | 'R1' | 'R2' | 'R3' | 'R7' | 'R8' | 'RR1' | 'RR2' | 'RR5' | 'RR6' | 'RR8' | 'RL1' | 'RL2' | 'RL3'
  | 'M0' | 'M1' | 'M2' | 'M4' | 'M5' | 'M7' | 'MR1' | 'MR3' | 'MR4' | 'MR5' | 'MR6' | 'ML1' | 'ML3' | 'ML5'
  | 'S0' | 'S1' | 'S2' | 'S4' | 'S5' | 'S7' | 'SR2' | 'SR3' | 'SR5' | 'SR7' | 'SR9' | 'SL2' | 'SL3' | 'SL4';

export interface TreeCardDef {
  id: TreeCardId;
  animal: Animal;
  kind: TreeKind;
  name: string;
  /** 효과 한 줄 — 한 단계의 효과를 쓴다(수치는 아래 상수에서 읽어 넣는다) */
  text: string;
  /** 몇 번까지 고를 수 있나 — 기본 능력 증가(T0 · R0 · M0 · S0)는 Infinity */
  max: number;
  /** 먼저 가지고 있어야 후보에 나온다(레벨업 카드만) */
  needs?: TreeCardId;
  /** 어울리는 레벨업 카드 — 희귀 후보의 첫 칸과 대신 고르기가 본다 */
  fits?: readonly TreeCardId[];
  /** 이 효과가 없으면 쓸모가 없는 카드 — 고를 때 없으면 1단계를 함께 준다(희귀 · 전설) */
  grants?: TreeCardId;
  /** 전설의 대가 한 줄 */
  cost?: string;
}

/** 고를 것 하나 — 카드마다 오른 순서대로 줄을 선다. 맨 앞 것만 후보(offer)가 있다 */
export interface TreePending {
  kind: TreeKind;
  /** 이 레벨이 되며 생겼다 — 기본 능력 증가의 크기는 **고른 때가 아니라 이 레벨**의 구간으로 정한다(미룰수록 이득이면 안 된다) */
  level: number;
  /** 후보 수(보통 3 · '넓은 안목' 4) */
  size: number;
  /** 내 차례가 이만큼 더 끝나면 서버가 대신 고른다 — 내 차례에 생긴 것은 2, 남의 차례에 생긴 것은 1에서 시작 */
  due: number;
}
export interface TreeOffer {
  options: TreeCardId[];
  /** 더 고를 수 있는 수(보통 1 · '천재 발명가'면 레벨업에서 2) */
  left: number;
  /** 이 후보에서 이미 고른 것이 있으면 다시 뽑을 수 없다 */
  taken: number;
  /** 이번 고르기에서 한 번이라도 보인 카드 — 다시 뽑을 때 처음 보는 것을 먼저 쓴다 */
  seen: TreeCardId[];
}
export interface TreeCard {
  /** 한 번이라도 열렸는가 — 다시 잠기지 않는다 */
  opened: boolean;
  /** 처리한 가장 높은 칸(enhanceSteps — Max 뒤로도 센다). 경험치가 줄었다 다시 올라도 또 고르지 않는다 */
  reached: number;
  /** 고른 카드 → 단계 */
  picks: Partial<Record<TreeCardId, number>>;
  /** 기본 능력 증가 · 작은 강화로 쌓은 %(처음 값에 견준 것) */
  base: number;
  tokens: number;
  queue: TreePending[];
  /** queue[0]의 후보 — 줄이 비었으면 null */
  offer: TreeOffer | null;
}
/** 한 편의 스킬 트리 — 카드 넷과, 고른 효과가 다음 차례까지 기억하는 것들 */
export interface TreeSide {
  cards: Record<Animal, TreeCard>;
  /** 직전에 고른 기술(디자인어 제외 · 복제로 나온 것도 제외) — 복제가 따라 한다 */
  last?: Animal;
  /** 방패 치기 — 상표토끼를 쓴 뒤 첫 특허랑이 공격을 기다린다 */
  bash: boolean;
  /** 겹무늬 — 지금 걸린 증폭을 쓰면 절반이 한 번 더 남는다 */
  echo: boolean;
  /** 되갚기 — 지난 내 차례 뒤로 공격을 받았다 */
  struck: boolean;
  /** 씨앗 묻기 — 실용신양을 쓰지 않고 마친 내 차례 수(TREE.seedMax까지) */
  seed: number;
  /** 기술 강화 — 실용신양으로 레벨이 오른 카드의 다음 효과 +% */
  honed: Partial<Record<Animal, number>>;
}
export type TreeState = Record<SideId, TreeSide>;

export function emptyTreeSide(open: boolean): TreeSide {
  const card = (): TreeCard => ({ opened: open, reached: 1, picks: {}, base: 0, tokens: 0, queue: [], offer: null });
  return {
    cards: { sheep: card(), rabbit: card(), mermaid: card(), tiger: card() },
    bash: false, echo: false, struck: false, seed: 0, honed: {},
  };
}

// ─── 수치 ────────────────────────────────────────────────────────────────

/** 처음 값(Lv.1) — 공격 · 회복 · 증폭 % · 추가 뽑기 장수. 실용신양은 여기에 무작위 카드 경험치(TREE_SHEEP_EXP)가 더 있다 */
export const TREE_BASE: Record<Animal, number> = { tiger: 60, rabbit: 50, mermaid: 40, sheep: 3 };
export const TREE_SHEEP_EXP = 5;
/** 승격 — 처음 값에 견준 %(지난 승격을 대신한다) */
export const TREE_PROMO: Record<Animal, Record<EnhanceCardTier, number>> = {
  tiger: { bronze: 0, silver: 100, gold: 220, rainbow: 320 },
  rabbit: { bronze: 0, silver: 100, gold: 220, rainbow: 320 },
  mermaid: { bronze: 0, silver: 50, gold: 100, rainbow: 150 },
  sheep: { bronze: 0, silver: 50, gold: 100, rainbow: 150 },
};
/** 기본 능력 증가 한 번의 크기(%) — 고를 것이 생긴 레벨의 등급으로 정한다 */
export const TREE_BASE_STEP: Record<Animal, Record<'bronze' | 'silver' | 'gold', number>> = {
  tiger: { bronze: 30, silver: 60, gold: 90 },
  rabbit: { bronze: 20, silver: 30, gold: 40 },
  mermaid: { bronze: 25, silver: 50, gold: 75 },
  sheep: { bronze: 30, silver: 40, gold: 50 },
};
/** 작은 강화(토큰 1개) — 처음 값의 % */
export const TREE_TOKEN_BASE = 10;

/** 카드 하나하나의 수치 — 단위는 %, 턴, 장. 카드 문구 · 계산(skillPower) · 엔진이 모두 여기를 읽는다 */
export const TREE = {
  // 🐯
  extraHit: 25, extraHitWild: 45, bleedPct: 15, bleedPctStep: 8, bleedTurns: 2, crit: 15, critCap: 60, critDmg: 200, healCut: 20,
  drain: 40, burst: 130, frenzyMax: 2, revenge: 50, deathblow: 50, stormHit: 70, endlessBleed: 50,
  // 🐰
  shield: 30, shieldStep: 15, regen: 12, regenTurns: 2, staunch: 1, hide: 8, thorns: 35, bash: 25, absorb: 25, spring: 35,
  bloom: 80, fortress: 2, legendHeal: 70, hitCap: 250,
  // 🧜‍♀️
  weak: 10, weakStep: 5, vuln: 8, cut: 50, linger: 20, copy: 60, perfectCopy: 100, steal: 50, echo: 50, seal: 1, worsen: 30,
  ampCap: 200, ampCapMaster: 300, halve: 50,
  // 🐑
  expBonus: 10, together: 50, lowest: 50, hone: 20, tune: 25, rest: 30, wideSize: 4, catchUp: 50, seed: 30, seedMax: 3,
  geniusPicks: 2, geniusCost: 30, overhaul: 2, harvest: 2,
} as const;

/** 이 편이 그 카드를 고른 단계(없으면 0) — id가 어느 동물의 카드인지는 앞 글자가 정한다 */
export function treeRank(side: Pick<TreeSide, 'cards'> | undefined, id: TreeCardId): number {
  return side?.cards[animalOfTree(id)].picks[id] ?? 0;
}
export function animalOfTree(id: TreeCardId): Animal {
  return id[0] === 'T' ? 'tiger' : id[0] === 'R' ? 'rabbit' : id[0] === 'M' ? 'mermaid' : 'sheep';
}
export const TREE_BASIC: Record<Animal, TreeCardId> = { tiger: 'T0', rabbit: 'R0', mermaid: 'M0', sheep: 'S0' };

/** 카드의 힘 — 처음 값에 곱하는 배수: 1 + 승격 % + 기본 강화 % (작은 강화 포함) */
export function treeStrength(animal: Animal, tier: EnhanceCardTier, base: number): number {
  return 1 + (TREE_PROMO[animal][tier] + base) / 100;
}

export function cloneTree(tree: TreeState): TreeState {
  return structuredClone(tree);
}
