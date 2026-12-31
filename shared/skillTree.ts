import type { Animal, SideId } from './types';
import { ENHANCE_PROMOTIONS, enhanceCardTier } from './enhance';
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

// ─── 카드 목록 — 처음 넣는 56장(카드마다 레벨업 6 · 희귀 5 · 전설 3) ─────────────────────────────

const stepsOf = (animal: Animal, unit: string, of = 100) => {
  const s = TREE_BASE_STEP[animal];
  const v = (pct: number) => `+${Math.round((of * pct) / 100)}${unit}`;
  return `${v(s.bronze)} (실버 ${v(s.silver)} · 골드 ${v(s.gold)})`;
};
type TreeExtra = Pick<TreeCardDef, 'needs' | 'fits' | 'grants' | 'cost'>;
const lv = (id: TreeCardId, name: string, max: number, text: string, needs?: TreeCardId): TreeCardDef =>
  ({ id, animal: animalOfTree(id), kind: 'level', name, text, max, ...(needs && { needs }) });
const rare = (id: TreeCardId, name: string, text: string, extra: TreeExtra = {}): TreeCardDef =>
  ({ id, animal: animalOfTree(id), kind: 'rare', name, text, max: 1, ...extra });
const legend = (id: TreeCardId, name: string, text: string, extra: TreeExtra = {}): TreeCardDef =>
  ({ id, animal: animalOfTree(id), kind: 'legend', name, text, max: 1, ...extra });

export const TREE_CARDS: readonly TreeCardDef[] = [
  // 🐯
  lv('T0', '기본 공격력 증가', Infinity, `피해 ${stepsOf('tiger', '', TREE_BASE.tiger)}`),
  lv('T1', '할퀴기 횟수 증가', 3, `할퀴기 +1회 — 덧붙는 타는 기본 피해의 ${TREE.extraHit}%`),
  lv('T2', '출혈 부여', 1, `공격하면 ${TREE.bleedTurns}턴 출혈 — 한 턴에 준 피해의 ${TREE.bleedPct}%`),
  lv('T3', '출혈량 증가', 3, `출혈 한 턴 +${TREE.bleedPctStep}%p`, 'T2'),
  lv('T6', '급소 노리기', 3, `치명타 확률 +${TREE.crit}% — 치명타는 피해 ${TREE.critDmg}%`),
  lv('T10', '회복 방해', 3, `맞은 상대의 회복 효율 −${TREE.healCut}% (1턴)`),
  rare('TR1', '흡혈', `내가 건 출혈이 깎은 체력의 ${TREE.drain}%만큼 내 체력 회복`, { fits: ['T2'], grants: 'T2' }),
  rare('TR2', '출혈 폭발', `출혈 중인 상대를 때리면 남은 출혈을 한꺼번에 터뜨린다 (남은 피해의 ${TREE.burst}%)`, { fits: ['T2'], grants: 'T2' }),
  rare('TR4', '난도질', `덧붙는 타의 위력 ${TREE.extraHit}% → ${TREE.extraHitWild}%`, { fits: ['T1'], grants: 'T1' }),
  rare('TR6', '광란', `치명타가 나면 할퀴기 1회 추가 (공격마다 ${TREE.frenzyMax}회까지)`, { fits: ['T6'], grants: 'T6' }),
  rare('TR11', '되갚기', `지난 내 차례 뒤로 공격을 받았으면 피해 +${TREE.revenge}%`),
  legend('TL1', '일격필살', `피해 +${TREE.deathblow}%`, { cost: '쿨타임 +1' }),
  legend('TL2', '폭풍 할퀴기', '할퀴기 횟수 ×2', { grants: 'T1', cost: `한 타의 위력 ${TREE.stormHit}%` }),
  legend('TL3', '멎지 않는 상처', '내가 건 출혈은 턴이 줄지 않는다 — 상대가 걷어 내야 멈춘다', { grants: 'T2', cost: `출혈량 −${100 - TREE.endlessBleed}%` }),
  // 🐰
  lv('R0', '기본 회복량 증가', Infinity, `회복 ${stepsOf('rabbit', '', TREE_BASE.rabbit)}`),
  lv('R1', '보호막 부여', 1, `회복량의 ${TREE.shield}%만큼 보호막도 생긴다`),
  lv('R2', '보호막 강화', 3, `보호막 비율 +${TREE.shieldStep}%p`, 'R1'),
  lv('R3', '지속 회복 부여', 1, `${TREE.regenTurns}턴 동안 차례가 끝날 때 회복량의 ${TREE.regen}%씩 더 회복`),
  lv('R7', '지혈', 3, `내게 걸린 출혈 −${TREE.staunch}턴`),
  lv('R8', '단단한 가죽', 3, `내 다음 차례까지 받는 공격 피해 −${TREE.hide}%`),
  rare('RR1', '가시 보호막', `보호막이 막은 공격 피해의 ${TREE.thorns}%를 공격한 상대에게 돌려준다`, { fits: ['R1'], grants: 'R1' }),
  rare('RR2', '방패 치기', `상표토끼를 쓴 뒤 첫 특허랑이 공격에 남은 보호막의 ${TREE.bash}%만큼 피해를 더한다`, { fits: ['R1'], grants: 'R1' }),
  rare('RR5', '피해 흡수', `내 다음 차례까지 받은 공격 피해의 ${TREE.absorb}%를 체력으로 되돌린다`, { fits: ['R8'] }),
  rare('RR6', '생명의 샘', `회복량의 ${TREE.spring}%를 다음 내 차례 시작에 한 번 더 회복`, { fits: ['R3'] }),
  rare('RR8', '정화', '나쁜 효과(출혈 · 약화 · 회복 효율 감소) 하나를 완전히 없앤다', { fits: ['R7'] }),
  legend('RL1', '만개', `회복 ×${1 + TREE.bloom / 100}`, { cost: '보호막이 생기지 않는다' }),
  legend('RL2', '철벽', `보호막 ×${TREE.fortress}`, { grants: 'R1', cost: `회복 −${100 - TREE.legendHeal}%` }),
  legend('RL3', '불가침', `내 다음 차례까지 공격 한 번에 받는 피해가 ${TREE.hitCap}을 넘지 않는다`, { cost: `회복 −${100 - TREE.legendHeal}%` }),
  // 🧜‍♀️
  lv('M0', '기본 증폭 증가', Infinity, `증폭 ${stepsOf('mermaid', '%p', TREE_BASE.mermaid)}`),
  lv('M1', '약화 부여', 1, `고른 상대의 기술 효과 −${TREE.weak}% (1턴)`),
  lv('M2', '약화 강화', 3, `약화 −${TREE.weakStep}%p 더`, 'M1'),
  lv('M4', '빈틈 만들기', 3, `고른 상대가 받는 피해 +${TREE.vuln}% (다음 내 차례까지)`),
  lv('M5', '배율 깎기', 1, `고른 상대가 쌓아 둔 증폭 −${TREE.cut}%`),
  lv('M7', '여운', 2, `증폭을 쓰고 나면 그 ${TREE.linger}%가 남는다`),
  rare('MR1', '복제', `내가 직전에 쓴 다른 기술을 ${TREE.copy}% 효과로 한 번 더 쓴다`),
  rare('MR3', '증폭 훔치기', `고른 상대가 쌓아 둔 증폭의 ${TREE.steal}%를 빼앗아 내게 더한다`, { fits: ['M5'] }),
  rare('MR4', '겹무늬', `증폭이 다음 기술 두 개에 든다 (두 번째는 ${TREE.echo}%)`, { fits: ['M7'] }),
  rare('MR5', '봉인', `고른 상대의 열린 카드 하나의 쿨타임 +${TREE.seal}`, { fits: ['M1'] }),
  rare('MR6', '약점 확대', `고른 상대에게 걸린 출혈 · 약화 · 회복 효율 감소의 양 +${TREE.worsen}% (1턴)`, { fits: ['M1', 'M4'], grants: 'M1' }),
  legend('ML1', '걸작', `증폭의 상한 +${TREE.ampCap}% → +${TREE.ampCapMaster}%`, { cost: '약화가 들지 않는다' }),
  legend('ML3', '효과 반감', `고른 상대의 다음 기술 효과를 ${TREE.halve}%로`),
  legend('ML5', '완벽한 복제', `내가 직전에 쓴 다른 기술을 ${TREE.perfectCopy}% 효과로 한 번 더 쓴다`, { cost: '쿨타임 +1' }),
  // 🐑
  lv('S0', '기본 성장량 증가', Infinity, `추가 뽑기와 경험치 ${stepsOf('sheep', '%')}`),
  lv('S1', '경험치 배율 증가', 3, `짝으로 얻는 경험치 +${TREE.expBonus}% (언제나)`),
  lv('S2', '함께 연구', 2, `경험치를 받는 카드 +1장 (덧붙는 카드는 ${TREE.together}%)`),
  lv('S4', '뒤처진 카드 돕기', 2, `레벨이 가장 낮은 카드가 받으면 경험치 +${TREE.lowest}%`),
  lv('S5', '기술 강화', 2, `실용신양으로 레벨이 오른 카드가 다음에 쓰일 때 효과 +${TREE.hone}%`),
  lv('S7', '정비', 3, `${TREE.tune}% 확률로 다른 카드 하나의 쿨타임 −1`),
  rare('SR2', '모두 함께', `경험치를 받지 못한 나머지 카드도 ${TREE.rest}%를 받는다`, { fits: ['S2'] }),
  rare('SR3', '넓은 안목', `실용신양으로 레벨이 오른 카드는 레벨업 카드가 ${TREE.wideSize}장 나온다`, { fits: ['S5'] }),
  rare('SR5', '우선 심사', '다른 카드 하나의 쿨타임을 없앤다', { fits: ['S7'] }),
  rare('SR7', '따라잡기', `나보다 카드 레벨 합이 높은 상대가 있으면 실용신양의 성장량 +${TREE.catchUp}%`, { fits: ['S4'] }),
  rare('SR9', '씨앗 묻기', `실용신양을 쓰지 않고 넘긴 내 차례마다 다음 성장량 +${TREE.seed}% (최대 +${TREE.seed * TREE.seedMax}%)`),
  legend('SL2', '천재 발명가', `이제부터 모든 카드의 레벨업에서 ${TREE.geniusPicks}장을 고른다`, { cost: `실용신양 성장량 −${TREE.geniusCost}%` }),
  legend('SL3', '총정비', `다른 카드 ${TREE.overhaul}장의 쿨타임을 없앤다`),
  legend('SL4', '대풍작', `추가 뽑기 ×${TREE.harvest}`, { cost: '쿨타임 +1' }),
];

const TREE_BY_ID = new Map(TREE_CARDS.map(c => [c.id, c]));
export function treeCard(id: TreeCardId): TreeCardDef {
  return TREE_BY_ID.get(id)!;
}
export function treeCardsOf(animal: Animal, kind: TreeKind): TreeCardDef[] {
  return TREE_CARDS.filter(c => c.animal === animal && c.kind === kind);
}

// ─── 후보 뽑기 · 대신 고르기 ─────────────────────────────────────────────────────
// ⚠️ enhance.ts와 서로 부르므로 그쪽 값은 함수 안에서만 쓴다(모듈이 읽히는 순간에는 아직 비어 있을 수 있다).

/** 그 레벨이 되며 생기는 고를 것 — Lv.2 ~ Max만(Max 뒤의 칸은 토큰만 준다) */
export function treePendingAt(animal: Animal, level: number): TreeKind {
  const at = ENHANCE_PROMOTIONS[animal];
  return level === at.max ? 'legend' : level === at.silver || level === at.gold ? 'rare' : 'level';
}
/** 기본 능력 증가 한 번의 %(처음 값에 견준 것) — 고를 것이 생긴 레벨의 등급으로 정한다 */
export function treeStepPct(animal: Animal, level: number): number {
  const tier = enhanceCardTier(animal, level);
  return TREE_BASE_STEP[animal][tier === 'rainbow' ? 'gold' : tier];
}

const hasPick = (card: TreeCard, id: TreeCardId) => (card.picks[id] ?? 0) > 0;
const fitsNow = (card: TreeCard, def: TreeCardDef) => !!def.fits?.some(id => hasPick(card, id));
/** 지금 후보에 나올 수 있는 카드 — 조건을 갖췄고 최대 단계가 아닌 것 */
function treePool(card: TreeCard, animal: Animal, kind: TreeKind): TreeCardDef[] {
  return treeCardsOf(animal, kind).filter(c => (card.picks[c.id] ?? 0) < c.max && (!c.needs || hasPick(card, c.needs)));
}

/**
 * 서로 다른 후보 — 레벨업은 이미 고른 것 · 이어지는 것이 두 배 잘 나오고, 희귀는 어울리는 것이 첫 칸에 온다. 풀이 모자라면 있는 만큼만.
 * seen이 있으면(다시 뽑기) 처음 보는 것 → 보였지만 지금은 없는 것 → 지금 보이는 것(card.offer) 순으로 채운다 — 토큰을 쓰고 같은 셋이 나오지 않게.
 */
export function drawTreeOptions(card: TreeCard, animal: Animal, pending: Pick<TreePending, 'kind' | 'size'>, rng: () => number, seen: readonly TreeCardId[] = []): TreeCardId[] {
  const shown = seen.length > 0 ? card.offer?.options ?? [] : [];
  const order = (c: TreeCardDef) => (shown.includes(c.id) ? 2 : seen.includes(c.id) ? 1 : 0);
  const weight = (c: TreeCardDef) => (c.kind === 'level' && (c.needs || hasPick(card, c.id)) ? 2 : 1);
  const out: TreeCardDef[] = [];
  let pool = treePool(card, animal, pending.kind);
  while (out.length < pending.size && pool.length > 0) {
    const next = Math.min(...pool.map(order));
    let from = pool.filter(c => order(c) === next);
    if (pending.kind === 'rare' && !out.some(c => fitsNow(card, c))) {
      const fit = from.filter(c => fitsNow(card, c));
      if (fit.length > 0) from = fit;
    }
    let roll = rng() * from.reduce((n, c) => n + weight(c), 0);
    const pick = from.find(c => (roll -= weight(c)) < 0) ?? from[from.length - 1];
    out.push(pick);
    pool = pool.filter(c => c !== pick);
  }
  return out.map(c => c.id);
}
/** 다시 뽑을 수 있는가 — 토큰이 있고, 아직 하나도 안 골랐고, 지금 보이는 것 말고 나올 것이 있을 때만(전설은 셋뿐이라 언제나 거짓) */
export function canRerollTree(card: TreeCard, animal: Animal): boolean {
  const { offer, queue } = card;
  if (card.tokens <= 0 || !offer || offer.taken > 0 || queue.length === 0) return false;
  return treePool(card, animal, queue[0].kind).some(c => !offer.options.includes(c.id));
}
/** 대신 고르기(지금 후보가 있을 때만 부른다) — 레벨업: 가진 효과의 강화 · 이어지는 것 → 기본 능력 → 무작위 / 희귀: 어울리는 것 → 무작위 / 전설: 무작위 */
export function autoPickOf(card: TreeCard, animal: Animal, rng: () => number): TreeCardId {
  const options = card.offer!.options.map(treeCard);
  const basic = TREE_BASIC[animal];
  const tiers = [
    options.filter(c => (c.kind === 'level' ? c.id !== basic && (c.needs || hasPick(card, c.id)) : fitsNow(card, c))),
    options.filter(c => c.id === basic),
    options,
  ];
  const from = tiers.find(t => t.length > 0)!;
  return from[Math.floor(rng() * from.length)].id;
}
