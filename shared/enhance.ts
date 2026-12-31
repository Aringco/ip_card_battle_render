import type { Animal, GameSettings, Place, SecondComp, SideId } from './types';
import { PLACE_ANIMALS } from './types';
import { SETTINGS_LIMITS, THRESHOLDS, clampSettings } from './constants';
import type { AcornState } from './acorn';
import type { TreeState } from './skillTree';
import type { SettingsLimits } from './constants';
import { SQUAD_TARGET_SCORE } from './squads';

// ─── 카드 강화 모드 — '혼자 놀기'의 두 번째 판 ─────────────────────────────────────
// 설계 전문은 저장소 루트의 ENHANCE_MODE.md.
//
// 일반 판과 다른 점은 넷이다.
// 1. **모든 카드가 처음부터 Lv.1로 열려 있다.** 경험치는 "쓰면 깎이는 자원"이 아니라 **누적해 강화하는 값**이다 —
//    기술을 써도 경험치가 줄지 않고, 레벨은 내려가지 않는다(최대 Lv.Max). 한 레벨에 필요한 경험치는 일반 판과 같다
//    (실용신양·상표토끼 10, 디자인어·특허랑이 20 — THRESHOLDS).
// 2. **카드 숫자가 모두 1이다.** 짝이 맞으면 모인 장수만큼 경험치가 오른다(화면의 카드에는 숫자가 없다).
// 3. 기술마다 **쿨타임**이 있다(쓴 뒤 그 수만큼 내 차례에 못 쓴다). 레벨이 오를수록 효과도 쿨타임도 커진다.
// 4. **턴 제한이 없다** — 목표 체력에 닿거나 상대 체력이 0이 되어야 끝난다(shared/sides.ts의 maxTurnOf가 Infinity).
// 5. (짝이 맞으면 그 카드의 기술이 저절로 발동하던 "짝 효과"는 2026-10-31에 걷었다 — 직관적이지 않았다. 짝은 경험치만 올린다.)
// 6. **장소를 누르면 여러 장이 나온다** — 동물 2종 장소(오두막·부둣가) 1~3장, 3종 장소(숲길·강가) 4~6장(ENHANCE_PLACE_DRAWS).
//
// 엔진·화면은 혼자 놀기 그대로다 — 나(A) 대 컴퓨터(B)의 팀전 1:1 판에 이 규칙을 얹은 것이다(화면은 GameLayout).
// 이 판인지는 `GameState.enhance`가 있느냐로 가른다.

/**
 * 승격하는 레벨(docs/SKILL_TREE_CONCEPT.md §2-3) — 디자인어 · 특허랑이는 레벨이 절반 빠르기로 오르므로 승격을 더 낮은 레벨에 둔다.
 * 브론즈(Lv.1) → 실버 → 골드 → Max. 테두리와 홀로도 이 등급을 따른다(화면 SkillChoiceBar의 data-enh-tier — 카드마다 홀로는 한 겹뿐이다).
 */
export const ENHANCE_PROMOTIONS: Record<Animal, { silver: number; gold: number; max: number }> = {
  sheep: { silver: 4, gold: 8, max: 11 },
  rabbit: { silver: 4, gold: 8, max: 11 },
  mermaid: { silver: 3, gold: 5, max: 7 },
  tiger: { silver: 3, gold: 5, max: 7 },
};
export function enhanceMaxLevel(animal: Animal): number {
  return ENHANCE_PROMOTIONS[animal].max;
}
export type EnhanceCardTier = 'bronze' | 'silver' | 'gold' | 'rainbow';
export function enhanceCardTier(animal: Animal, level: number): EnhanceCardTier {
  const at = ENHANCE_PROMOTIONS[animal];
  return level >= at.max ? 'rainbow' : level >= at.gold ? 'gold' : level >= at.silver ? 'silver' : 'bronze';
}

/**
 * 장소를 한 번 눌렀을 때 나오는 장수(최소~최대, 무작위) — 그 장소가 다루는 동물 수로 가른다(일반 판의 숫자 범위 5~10 / 10~15와 같은 기준).
 * 각 장은 그 장소의 동물 중 무작위다. 실용신양·도토리 축제의 예약 뽑기는 지금처럼 한 번에 한 장이다(장수가 곧 "카드 +N장"이다).
 */
export const ENHANCE_PLACE_DRAWS: Record<2 | 3, readonly [number, number]> = { 2: [1, 3], 3: [4, 6] };

/**
 * 도토리 축제의 배율(2026-11-02 요청) — 카드 강화 판의 축제는 무작위 장소에서 따로 뽑지 않고, **누른 장소의 장수 범위를 넓힌다.**
 * 장수는 3장 단위의 단계다(×1 = 1~3장, ×2 = 4~6장, ×3 = 7~9장 …). 동물 2종 장소(오두막 · 부둣가)는 ×1, 3종 장소(숲길 · 강가)는 한 단계 위(4~6장)에서
 * 시작하고, 축제 한 번(festivalDrawInfoAt의 count = c)마다 c단계 올라간다 — 축제 ×2면 오두막 4~6장 · 숲길 7~9장(2026-11-02 정정).
 * 기본 규칙(축제 한 번 1)이면 1턴 ×2 · 4턴마다 ×3 · ×4 …
 * (그 전에는 축제 한 번이 무작위 장소 4회였다 — 어느 장소에서 무엇이 나왔는지 알 수 없어 직관적이지 않았다.)
 */
export function enhanceFestivalMultiplier(festivalCount: number): number {
  return 1 + Math.max(0, festivalCount);
}

/** 이 장소의 장수 범위 — 축제가 걸려 있으면(festivalCount > 0) 넓어진다 */
export function enhancePlaceDrawRange(place: Place, festivalCount: number = 0): readonly [number, number] {
  const [min, max] = ENHANCE_PLACE_DRAWS[PLACE_ANIMALS[place].length >= 3 ? 3 : 2];
  const c = Math.max(0, festivalCount);
  return [min + 3 * c, max + 3 * c];
}

/** 이 장소에서 이번에 나올 장수 */
export function enhancePlaceDrawCount(place: Place, rng: () => number = Math.random, festivalCount: number = 0): number {
  const [min, max] = enhancePlaceDrawRange(place, festivalCount);
  return min + Math.floor(rng() * (max - min + 1));
}

/** 턴이 지날수록 장소에서 더 나오는 장수(2026-11-07) — drawGrowthTurns턴마다 +1(1턴은 0). 0이면 끈다 */
export function enhanceTurnDrawBonus(turn: number, settings: Pick<GameSettings, 'drawGrowthTurns'>): number {
  const every = settings.drawGrowthTurns ?? 0;
  return every > 0 ? Math.floor((Math.max(1, turn) - 1) / every) : 0;
}

/** 기술을 쓸 때마다 그 카드에 붙는 경험치(2026-11-07) */
/**
 * 후공 보상(2026-11-11) — 1:1 후공(= 마지막 자리)이 받는 시작 경험치. 봇 8000판에서 선공 승률 57% → 약 54% · 강 50%.
 * 3명 이상은 **자리 비례**: 차례 순서 seat(0 = 선)가 seat/(n−1)만큼 받는다(같은 봇으로 자리별 1위율이 가장 고르게 나온 방식 —
 * 모두 같은 양이면 선이 꼴찌가 되고, 자리마다 더 주면 마지막 자리가 너무 앞선다).
 */
export const ENHANCE_SECOND_COMP_EXP: Record<Exclude<SecondComp, 'off'>, Record<Animal, number>> = {
  weak: { sheep: 3, rabbit: 3, mermaid: 5, tiger: 5 },
  strong: { sheep: 5, rabbit: 5, mermaid: 8, tiger: 8 },
};
export function enhanceSecondCompExp(comp: SecondComp, seat: number, seats: number, scale = 1): Record<Animal, number> {
  const k = comp === 'off' || seats < 2 ? 0 : (seat / (seats - 1)) * scale;
  const base = comp === 'off' ? ENHANCE_SECOND_COMP_EXP.strong : ENHANCE_SECOND_COMP_EXP[comp];
  return { sheep: Math.round(base.sheep * k), rabbit: Math.round(base.rabbit * k), mermaid: Math.round(base.mermaid * k), tiger: Math.round(base.tiger * k) };
}

export const ENHANCE_USE_EXP: Record<Animal, number> = { sheep: 1, rabbit: 1, mermaid: 2, tiger: 2 };

/**
 * 배수 카드(2026-11-02 요청) — 카드 강화 판은 한 번에 나온 장수를 그대로 늘어놓지 않고 **큰 단위의 카드로 묶어** 내놓는다.
 * 128장이면 ×100 한 장 · ×10 두 장 · ×5 한 장 · 1 세 장. 카드의 num이 곧 그 카드가 뜻하는 장수다(짝 · 경험치 모두 num으로 센다 —
 * engine/drawCard.ts의 settleStacks). 수백 장이 한꺼번에 깔려 화면이 버벅이던 것을 없앤다.
 * 화면: ×5 구리 · ×10 은 · ×100 금 · ×1000 다이아 · ×10000 무지개, ×5부터 "쿵" 하고 떨어진다(BigCardSlam).
 */
export const ENHANCE_CARD_DENOMS = [1000, 100, 10, 5, 1] as const;
/**
 * n장을 배수 카드 묶음으로 — **작은 것부터** 돌려준다(큰 카드가 마지막에 떨어져 줄의 끝에 선다).
 * 1000 단위 · 10000 단위는 **각각 한 장으로 합친다**(2026-11-17 — 예약 뽑기 상한을 걷으며): 5만 장이 ×1000 오십 장이면 큰 카드 연출이
 * 장마다 이어져 수십 초가 걸린다. 합친 카드의 num은 그 단위의 배수(×3000 다이아 · ×50000 무지개 …)다(그림 등급은 enhanceDenomTier).
 */
export function splitEnhanceCount(n: number): number[] {
  const out: number[] = [];
  let rest = Math.max(0, Math.floor(n));
  for (const unit of [10000, 1000]) {
    if (rest >= unit) {
      out.push(rest - (rest % unit));
      rest %= unit;
    }
  }
  for (const d of ENHANCE_CARD_DENOMS) {
    while (rest >= d) {
      out.push(d);
      rest -= d;
    }
  }
  return out.reverse();
}
/** 배수 카드의 그림 등급(CSS .stack-card-denom-N) — ×1000 다이아(1000~9999) · ×10000 무지개(10000~)(2026-11-17) */
export function enhanceDenomTier(num: number): number {
  return num >= 10000 ? 10000 : num >= 1000 ? 1000 : num;
}
/** 화면에서 "쿵" 하고 떨어지는 카드인가 — ×5부터 */
export const ENHANCE_SLAM_FROM = 5;
/**
 * 큰 카드 하나의 연출 길이(ms) — 화면 가운데로 커지며 떠올랐다가 제자리에 쿵 떨어진다(화면 BigCardSlam · CSS .big-card-slam).
 * 많이 뽑으면 짧아진다(drawPlan.ts) — 화면과 서버의 연출 유예가 그 계획을 함께 읽는다.
 */
export function enhanceSlamMs(num: number): number {
  return num >= 10000 ? 1000 : num >= 1000 ? 900 : num >= 100 ? 780 : num >= 10 ? 680 : 600;
}

/** 회복 효율 감소 · 보호막 획득 감소가 이어지는 상대 차례 수 */
export const ENHANCE_HEAL_CUT_TURNS = 1;
/** 지속 회복 · 출혈이 쌓일 수 있는 최대 턴 수 — 넘는 몫은 버린다(6차 표 — 5차 표는 20 · 40) */
export const ENHANCE_REGEN_MAX_TURNS = 8;
export const ENHANCE_BLEED_MAX_TURNS = 12;
/**
 * 카드 강화 판의 예약 뽑기(실용신양 · 도토리 축제) 한 번의 상한 — 넘는 몫은 버린다(2026-10-30).
 * 실용신양에 디자인어 배율이 곱해지면 수천 장이 될 수 있다 — 그대로 뽑으면 한 갱신에 그만큼의 이벤트가 실리고
 * 화면의 롤 연출(rollDrawStep)이 몇 분을 넘는다.
 */
export const ENHANCE_RESERVED_DRAW_CAP = Infinity; // 2026-11-17 상한 해제(요청) — 큰 수는 1000 단위 카드 한 장으로 묶여 연출 길이가 늘지 않는다

/**
 * 한 차례에 쓸 수 있는 기술 수 — 방 규칙(settings.skillGrowth*)대로 N턴마다 하나씩 늘어 최대 M장(2026-10-30에 방 만들기 옵션이 됐다 —
 * 기본은 12턴마다 · 최대 2장: 1~12턴 1장 · 13턴부터 2장(2026-10-31 — 그 전 기본은 15턴마다 · 최대 3장)). 끄면 언제나 1장.
 * 같은 카드는 한 차례에 두 번 못 쓴다 — 쓰는 순간 쿨타임이 1 이상으로 서고, 차례가 끝나야 줄어든다(advanceTurn). 그래서 4장이 끝이다.
 */
export function enhanceSkillsPerTurn(
  turn: number,
  growth: Pick<GameSettings, 'skillGrowth' | 'skillGrowthTurns' | 'skillGrowthMax'> = ENHANCE_SETTINGS,
): number {
  if (!growth.skillGrowth) return 1;
  // 주기 0 — 첫 차례부터 최대 장수(2026-11-28 요청)
  if (growth.skillGrowthTurns <= 0) return growth.skillGrowthMax;
  const every = growth.skillGrowthTurns;
  return Math.min(growth.skillGrowthMax, 1 + Math.floor((Math.max(1, turn) - 1) / every));
}

/**
 * 경험치로 채운 칸 수 + 1 — 레벨과 같지만 Max에서 멈추지 않는다. Max 뒤에는 한 칸마다 토큰을 하나 준다(engine/growth.ts).
 * 한 칸은 실용신양 · 상표토끼 10, 디자인어 · 특허랑이 20이다(THRESHOLDS).
 */
export function enhanceSteps(animal: Animal, exp: number): number {
  return 1 + Math.floor(exp / THRESHOLDS[animal]);
}
/** 누적 경험치 → 레벨(1 ~ Max). 기술을 써도 내려가지 않는다 */
export function enhanceLevel(animal: Animal, exp: number): number {
  return Math.min(enhanceMaxLevel(animal), enhanceSteps(animal, exp));
}

/**
 * 승격 전(브론즈) 카드는 짝 · 싹쓸이로 얻는 경험치가 N배다(방 규칙 expGainMult, 2026-11-08 요청 — 초반 레벨업 · 승격을 앞당긴다).
 * 카드에 숫자가 적힌 경험치(실용신양 무작위 경험치 · 도토리 카드 · 기술 사용 경험치)는 적힌 대로 준다.
 */
export function enhanceExpGain(animal: Animal, currentExp: number, amount: number, mult: number): number {
  return enhanceLevel(animal, currentExp) < ENHANCE_PROMOTIONS[animal].silver ? amount * mult : amount;
}

/** 화면에 쓰는 레벨 이름 — 마지막 단계는 "Max" */
export function enhanceLevelLabel(animal: Animal, level: number): string {
  return level >= enhanceMaxLevel(animal) ? 'Max' : String(level);
}

/** 회복 효율 감소(N%)를 거친 회복량(반올림). 100%면 0 */
export function enhanceHealAfterCut(heal: number, cutPct: number): number {
  if (heal <= 0 || cutPct <= 0) return heal;
  return Math.max(0, Math.round(heal * (1 - Math.min(100, cutPct) / 100)));
}

/** 보호막 획득 감소를 거친 보호막(반올림) — 엔진 addShield와 화면 미리보기가 같이 쓴다 */
export function enhanceShieldAfterCut(shield: number, cutPct: number): number {
  return enhanceHealAfterCut(shield, cutPct);
}

/**
 * 판에 실리는 강화 상태 — 편마다 카드별로 "앞으로 못 쓰는 내 차례 수".
 * 0이면 지금 쓸 수 있다. 쓰는 순간 `쿨타임 + 1`로 세우고, 그 편의 차례가 끝날 때마다 1씩 줄인다(엔진 turnManager) —
 * 그래서 쓴 차례가 끝난 직후 화면에는 쿨타임 그대로의 숫자가 보이고, 그만큼의 내 차례를 건너뛴 뒤 다시 열린다.
 */
export interface EnhanceState extends EnhanceStatus {
  cooldowns: Record<SideId, Record<Animal, number>>;
  /**
   * 지금 차례인 편이 **이번 차례에** 쓴 카드(차례가 넘어갈 때 비운다 — 엔진 turnManager.advanceTurn). 잠금 판정에는 쓰지 않는다(쿨타임이 한다).
   * 화면 표시용이다 — 쓴 차례 안에서는 쿨타임 값에 그 차례 몫(+1)이 아직 들어 있어, 그대로 보이면 한 차례 2장 이상인 판에서
   * "2턴 남음"이 두 번째 기술을 고르자 "1턴 남음"으로 줄어드는 것처럼 보였다(2026-10-31). 화면은 enhanceCooldownShown으로 뺀다.
   */
  usedThisTurn?: Animal[];
  /** 도토리 카드(증강 — shared/acorn.ts). 도토리 축제가 이것을 연다(2026-11-06 — 그 전의 "장소 배율" 축제를 갈았다) */
  acorn?: AcornState;
  /** 스킬 트리 — 편 · 카드마다 고른 능력과 고를 것(shared/skillTree.ts) */
  tree: TreeState;
}

/**
 * 지속 효과 하나 — 남은 턴 수와 한 턴의 양(출혈은 깎는 양, 지속 회복은 오르는 양). turns 0이면 없다.
 * fresh는 turns 가운데 **그 편이 자기 차례에 스스로 건** 몫이다(상표토끼의 지속 회복) — "모든 지속 효과는 발동 턴의 다음 턴에" 드는
 * 규칙이라, 건 그 차례가 끝날 때는 그 몫을 빼고 센다(엔진 tickEnhanceStatus가 센 뒤 0으로 되돌린다).
 */
export interface EnhanceDot {
  turns: number;
  amount: number;
  fresh?: number;
  /** 출혈만 — 건 쪽의 도토리 카드가 더한 피해 %와 고정 피해(다시 걸리면 큰 쪽). 한 턴의 양(amount)에 이미 들어 있다 */
  bonusPct?: number;
  flat?: number;
  /** 출혈만 — 건 사람(흡혈 · 약점 확대 · "쓰러뜨린 횟수"가 읽는다) */
  by?: SideId;
  /** 출혈만 — 턴이 줄지 않는다(특허랑이 전설 '멎지 않는 상처'). 걷어 내야 멈춘다 */
  endless?: true;
}

/** 걷어 낼 수 있는 나쁜 효과의 이름 */
export type BadStatus = 'bleed' | 'weak' | 'vuln' | 'worsen' | 'halved' | 'healCut' | 'shieldCut';
/** 비율로 드는 나쁜 효과(약화 · 빈틈 · 회복 효율 감소 · 보호막 획득 감소) — 남은 그 편의 차례 수와 비율(%) */
export interface EnhanceHealCut {
  /** 빈틈만 — 건 사람. 남은 턴을 **건 사람의 차례가 끝날 때** 센다(맞는 쪽 차례로 세면 건 사람이 다시 때리기 전에 사라진다) */
  by?: SideId;
  turns: number;
  pct: number;
}

/** 상표토끼를 쓴 뒤 내 다음 차례가 시작될 때까지 이어지는 보호(단단한 가죽 · 불가침 · 피해 흡수 · 생명의 샘) */
export interface EnhanceShelter {
  /** 받는 공격 피해 −% */
  guard: number;
  /** 공격 한 번에 받는 피해의 상한(0 = 없음) */
  cap: number;
  /** 받은 공격 피해 가운데 되돌릴 % · 지금까지 받은 양 */
  absorb: number;
  taken: number;
  /** 다음 내 차례가 시작될 때 회복할 양 */
  spring: number;
}
export function emptyShelter(): EnhanceShelter {
  return { guard: 0, cap: 0, absorb: 0, taken: 0, spring: 0 };
}

/**
 * 편마다 걸린 지속 효과(체력창의 아이콘 · 기술 카드의 "÷N 적용"이 읽는다). 화면은 연출 순간까지 이 묶음을 통째로 가린다 —
 * 그래서 이벤트(skillApplied · enhanceTick)가 적용 직후의 묶음을 `status`로 함께 싣는다(cloneEnhanceStatus).
 *
 * 모든 지속 효과는 **발동한 차례의 다음 차례, 행동 선택이 끝난 뒤**에 든다 — 그 편이 차례를 마칠 때(엔진 turnManager.advanceTurn)
 * 출혈 → 지속 회복 순으로 한 번씩 들고 남은 턴이 하나씩 준다. 효과 감소 · 회복 효율 감소도 같은 자리에서 준다.
 */
export interface EnhanceStatus {
  /** 약화(상대 디자인어) — 고르는 기술(디자인어 제외)의 효과 −% */
  weak: Record<SideId, EnhanceHealCut>;
  /** 빈틈(상대 디자인어) — 받는 공격 피해 +% */
  vuln: Record<SideId, EnhanceHealCut>;
  /** 약점 확대(상대 디자인어) — 걸려 있는 나쁜 효과(출혈 · 약화 · 회복 효율 감소)의 양 +% */
  worsen: Record<SideId, EnhanceHealCut>;
  /** 효과 반감(상대 디자인어 전설) — 다음에 고르는 기술(디자인어 제외) 하나의 효과가 절반 */
  halved: Record<SideId, boolean>;
  /** 상표토끼가 다음 내 차례까지 두른 보호 */
  shelter: Record<SideId, EnhanceShelter>;
  /** 출혈(상대 특허랑이 — 최대 40턴) · 지속 회복(내 상표토끼 — 최대 20턴). 다시 걸리면 턴은 더하고 한 턴의 양은 새로 건 값(enhanceDotTick). */
  bleed: Record<SideId, EnhanceDot>;
  regen: Record<SideId, EnhanceDot>;
  /** 회복 효율 감소(상대 특허랑이 Lv.6+ — 그 편의 다음 1턴). 그동안 그 편의 모든 회복(기술 · 지속 회복)이 줄어든다. */
  healCut: Record<SideId, EnhanceHealCut>;
  /**
   * 보호막 획득 감소(상대 특허랑이의 도토리 카드 — 그 편의 다음 1턴, 2026-11-30). 그동안 그 편이 얻는 모든 보호막(상표토끼 · 도토리 카드)이 줄어든다.
   * 회복 효율 감소와 같은 자리에서 준다. 예전 판의 상태에는 없을 수 있다.
   */
  shieldCut?: Record<SideId, EnhanceHealCut>;
  /**
   * 기술 회피 확률(%, 내 디자인어 Lv.Max) — 쓴 순간부터 그 편의 다음 차례가 시작될 때까지(엔진 advanceTurn이 지운다).
   * 나를 노리는 기술마다 따로 굴려, 피하면 그 기술이 나에게 거는 것(피해 · 출혈 · 회복 감소 · 이로운 효과 제거 ·
   * 배율 나누기 · 효과 ÷10)이 하나도 들지 않는다. 0이면 없다. 예전 판의 상태에는 없을 수 있다.
   */
  evade?: Record<SideId, number>;
  /** 보호막(도토리 카드 — 시작 체력의 20%까지). 공격 · 출혈 피해를 먼저 막는다. 예전 판의 상태에는 없을 수 있다 */
  shield?: Record<SideId, number>;
}

/** 지속 효과 묶음의 복사본 — 직렬화와 이벤트의 `status`가 쓴다(엔진 상태를 그대로 실으면 뒤의 변경이 따라 들어간다). */
export function cloneEnhanceStatus(e: EnhanceStatus): EnhanceStatus {
  const copy = <T extends object>(r: Record<SideId, T> | undefined) =>
    Object.fromEntries(Object.entries(r ?? {}).map(([s, d]) => [s, { ...d }])) as Record<SideId, T>;
  return {
    weak: copy(e.weak),
    vuln: copy(e.vuln),
    worsen: copy(e.worsen),
    halved: { ...e.halved },
    shelter: copy(e.shelter),
    bleed: copy(e.bleed),
    regen: copy(e.regen),
    healCut: copy(e.healCut),
    shieldCut: copy(e.shieldCut),
    evade: { ...(e.evade ?? {}) },
    shield: { ...(e.shield ?? {}) },
  };
}

/**
 * 카드 강화 모드의 기본 규칙. **체력(targetScore)은 고르지 않는다** — 피해와 회복이 정해진 숫자라 체력만 늘리면 판이 끝나지 않는다.
 * 승리 방식이 무엇이든 900이고(기본 900에서 시작해 1800이면 승리 · 섬멸전 1800에서 · 번영전 0에서 — startHpOf), 강화전 팀전만 SQUAD_TARGET_SCORE다.
 */
export const ENHANCE_SETTINGS: GameSettings = {
  firstTeam: 'A',
  targetScore: 900,
  // 카드 강화 판의 도토리 축제 = 도토리 카드 고르기(2026-11-06 — shared/acorn.ts). 축제 시작 턴부터 festivalDrawIncreaseInterval턴마다 열린다
  // (기본 3 · 7 · 11 · 15턴). festivalDrawCount는 이 판에서 쓰지 않는다. (그 전: 1턴부터 장소 배율 ×2, 4턴마다 +1)
  festivalTurn: 3,
  festivalDrawCount: 1,
  festivalDrawIncreaseInterval: 4,
  drawTimeSec: 15,
  actionTimeSec: 10,
  noActionTimeSec: 3,
  pauseMaxCount: 3,
  pauseMaxMin: 5,
  skillGrowth: true,
  skillGrowthTurns: 12,
  skillGrowthMax: 2,
  drawGrowthTurns: 1,
  expGainMult: 2,
  secondComp: 'weak',
  winMode: 'normal',
  squadOrder: 'team',
  cardUnlock: 'exp',
};

/**
 * 카드 강화 판의 목표 점수(= 시작 체력) 상한 — 2500(승리선 5000). 일반 판은 그대로 SETTINGS_LIMITS(1~500)다.
 * 같은 날 두 번 바뀌었다(2026-10-29): 500 → "한계치 제거"(10억) → 2500. 상한이 없을 때 일곱 자리 체력이 구슬 칸을 넘쳤다.
 */
export const ENHANCE_TARGET_SCORE_MAX = 50000; // 2026-11-17 — 화면의 목표 점수(승리선) 10만. 화면 입력은 100점 단위라 최소도 100(시작 체력 50)
export const ENHANCE_SETTINGS_LIMITS: SettingsLimits = {
  ...SETTINGS_LIMITS,
  targetScore: { min: 50, max: ENHANCE_TARGET_SCORE_MAX },
};
/** 카드 강화 판의 규칙 정리(방이 부른다) — 체력은 보낸 값을 받지 않고 언제나 정해진 값으로 덮어쓴다 */
export function clampEnhanceSettings(input: Partial<GameSettings> | undefined, squads = false): GameSettings {
  return clampSettings({ ...ENHANCE_SETTINGS, ...input, targetScore: squads ? SQUAD_TARGET_SCORE : ENHANCE_SETTINGS.targetScore }, ENHANCE_SETTINGS_LIMITS);
}

// ─── 두 판(일반 · 강화)이 함께 쓰는 레벨 계산 ───────────────────────────────────────
// 서버 엔진(skills.ts의 levelOf)과 화면(동물 표·상대 목록·기술 카드)이 **같은 함수**로 레벨을 구해야 한다 —
// 한쪽만 강화 규칙을 알면 화면은 Lv.0인데 서버는 쓸 수 있다고 하는 식으로 어긋난다.

/** 레벨 — 일반 판은 floor(경험치 / 임계값), 강화 판은 1 + floor(경험치 / 임계값)이고 Lv.Max에서 멈춘다. */
export function skillLevelFor(enhance: boolean, animal: Animal, exp: number): number {
  return enhance ? enhanceLevel(animal, exp) : Math.floor(exp / THRESHOLDS[animal]);
}

/**
 * 경험치 막대에 쓰는 값 — 이번 레벨 안에서 쌓은 양(inLevel)과 다음 레벨까지의 폭(need).
 * 강화 판의 Max에서도 막대는 다음 토큰까지 계속 찬다(over = Max 뒤로 채운 칸 수, Max가 아니면 0).
 */
export function expProgressFor(enhance: boolean, animal: Animal, exp: number): { level: number; inLevel: number; need: number; over: number } {
  const t = THRESHOLDS[animal];
  if (!enhance) return { level: Math.floor(exp / t), inLevel: exp % t, need: t, over: 0 };
  return { level: enhanceLevel(animal, exp), inLevel: exp % t, need: t, over: Math.max(0, enhanceSteps(animal, exp) - enhanceMaxLevel(animal)) };
}

/** 걸려 있는 비율 효과의 지금 값(%) — 남은 턴이 없으면 0 */
const pctOf = (c: EnhanceHealCut | undefined): number => (c && c.turns > 0 ? c.pct : 0);
type WithEnhance = { enhance?: EnhanceState | null };
/** 약점 확대가 나쁜 효과의 양에 곱하는 값(1 = 없음) */
export function enhanceWorsenOf(state: WithEnhance, side: SideId): number {
  return 1 + pctOf(state.enhance?.worsen?.[side]) / 100;
}
/** 약화 · 빈틈은 이 값(%)에서 멈춘다 — 그 이상이면 상대가 아무것도 못 한다 */
export const ENHANCE_WEAK_CAP = 50;
/** 이 편에 걸린 약화(%) — 고르는 기술(디자인어 제외)의 효과가 이만큼 준다. 도토리 카드의 '약화 무시'는 skillPower가 덜어 낸다 */
export function enhanceWeakOf(state: WithEnhance, side: SideId): number {
  return Math.min(ENHANCE_WEAK_CAP, pctOf(state.enhance?.weak?.[side]) * enhanceWorsenOf(state, side));
}
/** 이 편에 걸린 빈틈(%) — 받는 공격 피해가 이만큼 는다 */
export function enhanceVulnOf(state: WithEnhance, side: SideId): number {
  return Math.min(ENHANCE_WEAK_CAP, pctOf(state.enhance?.vuln?.[side]));
}

/** 이 편의 지금 회복 효율 감소(%) — 강화 판이 아니거나 걸린 것이 없으면 0 */
export function enhanceHealCutOf(state: WithEnhance, side: SideId): number {
  return Math.min(100, pctOf(state.enhance?.healCut?.[side]) * enhanceWorsenOf(state, side));
}

/** 이 편의 지금 보호막 획득 감소(%) — 강화 판이 아니거나 걸린 것이 없으면 0 */
export function enhanceShieldCutOf(state: { enhance?: EnhanceState | null }, side: SideId): number {
  const c = state.enhance?.shieldCut?.[side];
  return c && c.turns > 0 ? c.pct : 0;
}

/** 이 편의 이 카드가 앞으로 못 쓰는 내 차례 수(강화 판이 아니면 언제나 0). */
export function enhanceCooldownLeft(
  state: { enhance?: EnhanceState | null },
  side: SideId,
  animal: Animal,
): number {
  return state.enhance?.cooldowns[side]?.[animal] ?? 0;
}

/**
 * 화면에 보일 "남은 쿨타임" — 이 카드를 다시 쓰기까지 건너뛸 내 차례 수. 이번 차례에 쓴 카드는 저장값에서 그 차례 몫(+1)을 뺀다
 * (0이면 "다음 차례에 다시"). 잠금 여부는 이 값이 아니라 enhanceCooldownLeft로 본다.
 */
export function enhanceCooldownShown(
  state: { activeTeam: SideId; enhance?: EnhanceState | null },
  side: SideId,
  animal: Animal,
): number {
  const left = enhanceCooldownLeft(state, side, animal);
  const usedNow = state.activeTeam === side && (state.enhance?.usedThisTurn ?? []).includes(animal);
  return usedNow ? Math.max(0, left - 1) : left;
}
