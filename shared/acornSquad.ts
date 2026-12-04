import type { Animal, GameState, SideId, SquadId } from './types';
import type { AcornCardDef, AcornEffect, AcornIcon, AcornStatKey, AcornTier } from './acorn';

// 팀전 전용 도토리 카드(docs/TEAM_ENHANCE_ROADMAP.md §5-2) — 강화전 팀전의 축제에서만 후보로 나온다. 효과는 고른 사람의 **팀** 또는 적 팀에 든다
// (기존 카드는 팀전에서도 고른 사람에게만). 수치는 화면에 보이는 값 그대로다(ACORN_POWER를 곱하지 않는다). 엔진 적용은 server/engine/squadCards.ts.
// 목록은 ACORN_CARDS와 따로 둔다 — 그래야 다른 판의 후보 · 갤러리 북 · 팩에 섞이지 않는다.

/** 팀전 축제의 후보 수 · 한 칸이 팀전 전용 카드일 확률 */
export const ACORN_OFFER_SQUAD = 4;
export const ACORN_SQUAD_SLOT_CHANCE = 0.3;

export type SquadEffect =
  /** 다음 바퀴부터 차례 순서를 다시 정한다 */
  | { k: 'reorder' }
  /** 차례 순서를 거꾸로 */
  | { k: 'reverse' }
  /** 다음 바퀴 한 번 우리 팀이 맨 앞에서 */
  | { k: 'teamFirst' }
  /** 쉬는 적의 휴식 +n(한 팀 · 모든 적) */
  | { k: 'restAdd'; n: number; scope: 'squad' | 'all' }
  /** 판 동안 적이 휴식을 시작할 때마다 +1 */
  | { k: 'restAura'; scope: 'squad' | 'all' }
  /** 쉬는 팀원 한 명의 휴식 −n */
  | { k: 'restCut'; n: number }
  /** 우리 팀이 쓰러져 휴식을 시작할 때마다 −n(최소 1) */
  | { k: 'restCutAura'; n: number }
  /** 휴식에서 돌아올 때마다 시작 체력의 pct% 보호막 */
  | { k: 'returnShield'; pct: number }
  /** 다음에 쓰러질 때 게이지가 줄지 않는다 */
  | { k: 'gaugeGuard' }
  /** 다음에 채울 때 게이지 하나 더 */
  | { k: 'gaugeBonus' }
  /** 적 팀 하나의 게이지 −1 */
  | { k: 'gaugeHit' }
  /** 팀 전원의 능력치 */
  | { k: 'teamStat'; stat: AcornStatKey; v: number }
  /** 내가 다른 아군에게 거는 기술 효과 +pct% */
  | { k: 'allyBoost'; pct: number }
  /** 내가 짝으로 얻는 경험치의 pct%를 팀원도 */
  | { k: 'expShare'; pct: number }
  /** 바로 앞 차례가 팀원이었으면 내 첫 기술 +pct% */
  | { k: 'chainBoost'; pct: number }
  /** 팀원이 쓰러지면 쓰러뜨린 적에게 출혈 */
  | { k: 'avengeBleed'; amount: number; turns: number }
  /** 팀원이 쓰러질 때마다 남은 팀원 회복 */
  | { k: 'avengeHeal'; pct: number };

/** 고르면서 대상을 골라야 하는 효과 — 적 팀 하나 또는 쉬는 팀원 하나 */
export function squadChoiceOf(fx: readonly AcornEffect[]): 'squad' | 'ally' | null {
  for (const e of fx) {
    if (e.k === 'gaugeHit' || ((e.k === 'restAdd' || e.k === 'restAura') && e.scope === 'squad')) return 'squad';
    if (e.k === 'restCut') return 'ally';
  }
  return null;
}

const card = (id: string, family: Animal | 'diamond', tier: AcornTier | 0, name: string, icon: AcornIcon, fx: AcornEffect[]): AcornCardDef =>
  ({ id, family, tier, name, icon, scope: 'squad', fx });

export const ACORN_SQUAD_CARDS: readonly AcornCardDef[] = [
  // ① 차례 순서
  card('sq01', 'mermaid', 3, '심사 순서 재지정', 'layers', [{ k: 'reorder' }]),
  card('sq02', 'mermaid', 2, '역순 심사', 'hourglass', [{ k: 'reverse' }]),
  card('sq03', 'diamond', 0, '팀 우선심사', 'crown', [{ k: 'teamFirst' }]),
  // ② 적의 휴식
  card('sq04', 'tiger', 2, '권리 정지 신청', 'ban', [{ k: 'restAdd', n: 1, scope: 'squad' }]),
  card('sq05', 'tiger', 3, '직권 정지', 'gavel', [{ k: 'restAdd', n: 1, scope: 'all' }, { k: 'ward', pct: 15 }]),
  card('sq06', 'diamond', 0, '권리 정지 연장', 'clock', [{ k: 'restAura', scope: 'squad' }]),
  card('sq07', 'tiger', 4, '무기한 권리 정지', 'hourglass', [{ k: 'restAura', scope: 'all' }, { k: 'ward', pct: 30 }]),
  // ③ 우리 팀의 휴식
  card('sq08', 'rabbit', 1, '기간 연장 신청', 'scroll', [{ k: 'restCut', n: 1 }]),
  card('sq09', 'rabbit', 3, '권리 회복 신청', 'heart', [{ k: 'restCutAura', n: 1 }]),
  card('sq10', 'rabbit', 2, '신속 복귀', 'shield', [{ k: 'returnShield', pct: 10 }]),
  // ④ 팀 게이지
  card('sq11', 'rabbit', 2, '공동 방어', 'shield', [{ k: 'gaugeGuard' }]),
  card('sq12', 'diamond', 0, '공동 등록', 'seal', [{ k: 'gaugeBonus' }]),
  card('sq13', 'tiger', 4, '공동 권리 무효화', 'ban', [{ k: 'gaugeHit' }]),
  // ⑤ 팀 전원 능력치
  card('sq14', 'rabbit', 1, '공동 방어 체계', 'shield', [{ k: 'teamStat', stat: 'guard', v: 5 }]),
  card('sq15', 'sheep', 2, '공동 출원', 'book', [{ k: 'teamStat', stat: 'exp', v: 10 }]),
  card('sq16', 'diamond', 0, '특허 풀', 'sparkle', [{ k: 'teamStat', stat: 'skill', v: 10 }]),
  card('sq17', 'mermaid', 3, '공동 회피', 'eye', [{ k: 'teamStat', stat: 'evade', v: 5 }]),
  // ⑥ 아군 지원 · 연계
  card('sq18', 'rabbit', 2, '통상실시권 허락', 'key', [{ k: 'allyBoost', pct: 20 }]),
  card('sq19', 'sheep', 3, '크로스 라이선스', 'layers', [{ k: 'expShare', pct: 25 }]),
  card('sq20', 'mermaid', 1, '연계 출원', 'bolt', [{ k: 'chainBoost', pct: 15 }]),
  card('sq21', 'tiger', 2, '침해 소송', 'gavel', [{ k: 'avengeBleed', amount: 22, turns: 3 }]),
  card('sq22', 'rabbit', 4, '권리 승계', 'heart', [{ k: 'avengeHeal', pct: 10 }]),
];

/** 팀 하나의 도토리 상태 — 한 번 쓰는 효과와 대상을 고른 효과. 늘 드는 효과는 팀원들이 가진 카드에서 바로 읽는다 */
export interface AcornSquad {
  guard: number;
  bonus: number;
  /** 휴식을 시작할 때 +1을 받는 적 팀들(겹치면 겹친 만큼) */
  aura: SquadId[];
}

type SquadPassive = 'restCutAura' | 'returnShield' | 'allyBoost' | 'expShare' | 'chainBoost' | 'avengeHeal';
/** 이 카드들이 주는 한 효과의 합 */
export function squadPassiveOf(owned: ReadonlyArray<Pick<AcornCardDef, 'fx'>>, k: SquadPassive): number {
  return owned.flatMap(c => c.fx).reduce((sum, e) => sum + (e.k !== k ? 0 : 'pct' in e ? e.pct : 'n' in e ? e.n : 0), 0);
}

export function squadEffectText(e: SquadEffect, statText: (stat: AcornStatKey, v: number) => string): string {
  switch (e.k) {
    case 'reorder': return '다음 바퀴부터 차례 순서를 다시 정한다';
    case 'reverse': return '차례 순서가 거꾸로 흐른다';
    case 'teamFirst': return '다음 바퀴는 우리 팀이 맨 먼저 (1회)';
    case 'restAdd': return `${e.scope === 'squad' ? '적 팀 하나의' : '모든 적의'} 쉬는 사람 휴식 +${e.n}턴`;
    case 'restAura': return `${e.scope === 'squad' ? '적 팀 하나가' : '모든 적이'} 휴식을 시작할 때마다 +1턴`;
    case 'restCut': return `쉬는 팀원 한 명의 휴식 −${e.n}턴`;
    case 'restCutAura': return `팀원이 쓰러져 쉴 때마다 휴식 −${e.n}턴 (최소 1턴)`;
    case 'returnShield': return `팀원이 휴식에서 돌아오면 보호막 +시작 체력의 ${e.pct}%`;
    case 'gaugeGuard': return '다음에 팀원이 쓰러져도 팀 게이지가 줄지 않는다 (1회)';
    case 'gaugeBonus': return '다음에 팀원이 목표 체력을 채우면 팀 게이지 +2 (1회)';
    case 'gaugeHit': return '적 팀 하나의 게이지 −1 (마지막 한 칸은 깎지 못한다)';
    case 'teamStat': return `팀 전원 · ${statText(e.stat, e.v)}`;
    case 'allyBoost': return `내가 다른 팀원에게 거는 기술 효과 +${e.pct}%`;
    case 'expShare': return `내가 짝으로 얻는 경험치의 ${e.pct}%를 팀원도 얻는다`;
    case 'chainBoost': return `바로 앞 차례가 팀원이었으면 내 첫 기술 효과 +${e.pct}%`;
    case 'avengeBleed': return `팀원이 쓰러지면 쓰러뜨린 적에게 출혈 ${e.turns}턴 (턴당 ${e.amount})`;
    case 'avengeHeal': return `팀원이 쓰러질 때마다 남은 팀원 체력 +시작 체력의 ${e.pct}%`;
  }
}

/** 다른 팀원에게 쓰거나(allyBoost) 팀원 바로 뒤에 두는 첫 기술(chainBoost)의 덤 % — 엔진과 화면 미리보기가 같이 쓴다 */
export function squadSkillPct(state: GameState, from: SideId, to: SideId, cards: ReadonlyArray<Pick<AcornCardDef, 'fx'>>): number {
  if (!state.squads) return 0;
  const prev = state.enhance?.acorn?.prev;
  const chained = prev !== undefined && prev !== from && state.skillsUsedThisTurn === 0
    && Object.values(state.squads).some(s => s.sides.includes(prev) && s.sides.includes(from));
  return (to !== from ? squadPassiveOf(cards, 'allyBoost') : 0) + (chained ? squadPassiveOf(cards, 'chainBoost') : 0);
}
