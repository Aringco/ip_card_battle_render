import type { AcornEffect, AcornStatKey } from 'shared';
import { ACORN_CAPS, ENHANCE_BLEED_MAX_TURNS, ENHANCE_REGEN_MAX_TURNS, acornEffectText, acornEffectsOf } from 'shared';

/**
 * 도토리 카드 자세한 설명(갤러리 북의 크게 보기 — 2026-11-28 요청). 효과 문구는 판 안의 카드와 같은 `acornEffectText`(shared)이고,
 * 여기서는 그 효과가 **판에서 언제 · 어떻게 드는지**를 한 줄 덧붙인다. 수치는 엔진(server/engine/acorn.ts · skills.ts)의 실제 규칙과 같아야 한다 —
 * 상한은 shared의 ACORN_CAPS를 그대로 읽는다. 효과를 더하거나 규칙을 바꾸면 여기 설명도 함께 고칠 것.
 */

export type AcornTiming = '영구' | '즉시' | '다음 한 번' | '조건' | '턴마다' | '판에 한 번' | '충전';

export interface AcornDetailLine {
  /** 효과 문구(카드와 같은 문장) */
  text: string;
  timing: AcornTiming;
  /** 판에서 언제 · 어떻게 드는지 */
  note: string;
}

const cap = (n: number) => ` 같은 효과는 모두 합쳐 최대 ${n}%까지 든다.`;

const STAT_NOTE: Record<AcornStatKey, string> = {
  dmg: '특허랑이로 공격할 때마다 피해가 늘어난다.' + cap(ACORN_CAPS.dmg),
  dmgBleed: '공격하는 순간 대상에게 출혈이 걸려 있을 때만 더해진다.' + cap(ACORN_CAPS.dmg),
  dmgHalf: '공격하는 순간 대상의 체력으로 판정한다.' + cap(ACORN_CAPS.dmg),
  dmgExec: '공격하는 순간 대상의 체력으로 판정한다 — 마무리 일격용.' + cap(ACORN_CAPS.dmg),
  bleed: '특허랑이가 거는 출혈의 한 턴 피해(체력에 든 공격 피해의 50%)에 더해진다.' + cap(ACORN_CAPS.bleed),
  bleedTurns: `특허랑이로 출혈을 걸 때 턴이 더 붙는다(출혈은 최대 ${ENHANCE_BLEED_MAX_TURNS}턴).`,
  bleedFlat: '내가 건 출혈이 상대 차례 끝에 들 때마다 고정 피해가 더해진다.',
  regen: '상표토끼가 거는 지속 회복의 한 턴 양에 더해진다.' + cap(ACORN_CAPS.regen),
  regenFlat: '지속 회복이 들 때마다 고정량이 더해진다.',
  regenTurns: '상표토끼로 지속 회복을 걸 때 턴이 더 붙는다.',
  regenCap: `지속 회복이 쌓일 수 있는 최대 턴(기본 ${ENHANCE_REGEN_MAX_TURNS}턴)이 늘어난다.`,
  guard: '상대 특허랑이의 공격을 받을 때 보호막보다 먼저 줄어든다.' + ` 피해 감소는 모두 합쳐 최대 ${ACORN_CAPS.guard}%.`,
  guardFirst: '한 턴에 처음 받는 공격에만 든다.' + ` 피해 감소는 모두 합쳐 최대 ${ACORN_CAPS.guard}%.`,
  guardLow: '공격을 받는 순간 내 체력으로 판정한다.' + ` 피해 감소는 모두 합쳐 최대 ${ACORN_CAPS.guard}%.`,
  bleedGuard: '내게 걸린 출혈이 들 때 줄어든다.' + cap(ACORN_CAPS.bleedGuard),
  skill: '실용신양의 추가 카드 · 상표토끼의 즉시 회복 · 특허랑이의 공격력에 더해진다(디자인어 배율 위에 얹는다).' + cap(ACORN_CAPS.skill),
  exp: '장소에서 짝을 맞춰 얻는 경험치가 늘어난다.' + cap(ACORN_CAPS.exp),
  divIgnore: '상대 디자인어가 내게 건 약화를 그만큼 덜 받는다.',
  healCut: '공격받은 상대는 다음 1턴 동안 회복(상표토끼 · 지속 회복)이 줄어든다.' + cap(ACORN_CAPS.healCut),
  healCutBleed: '대상에게 출혈이 걸려 있을 때만 더해진다.' + cap(ACORN_CAPS.healCut),
  pierce: '상대가 가진 피해 감소 효과를 그만큼 덜어 내고 공격한다.',
  shieldCut: '공격받은 상대는 다음 1턴 동안 얻는 보호막(상표토끼 · 도토리 카드 · 지속 회복의 보호막)이 줄어든다. 이미 가진 보호막은 그대로다.' + cap(ACORN_CAPS.shieldCut),
  shieldPierce: '그 몫의 공격은 상대 보호막을 지나 곧바로 체력에 든다 — 출혈도 체력에 든 피해로 걸리므로 함께 세진다.',
  evade: '상대의 특허랑이 · 디자인어처럼 나를 노리는 기술마다 따로 굴려 피한다.' + cap(ACORN_CAPS.evade),
  procPct: '실용신양 · 상표토끼 · 특허랑이를 쓸 때 확률을 굴린다(한 차례에 한 번까지).' + cap(ACORN_CAPS.proc),
  procAmt: '추가 발동이 일어났을 때 더하는 양이다 — 같은 효과가 여럿이면 큰 쪽.',
  healShield: '상표토끼로 즉시 회복할 때 그 일부가 보호막으로도 쌓인다. 보호막은 특허랑이 공격을 먼저 받아 낸다(출혈은 못 막는다).',
  regenShield: '지속 회복이 들 때 그 일부가 보호막으로도 쌓인다. 보호막은 특허랑이 공격을 먼저 받아 낸다(출혈은 못 막는다).',
  reflectPct: '상대 특허랑이의 공격을 받을 때 확률을 굴린다(한 차례에 한 번까지).',
  reflectAmt: '반사가 일어났을 때 되돌리는 양이다 — 같은 효과가 여럿이면 큰 쪽.',
  cdProc: '기술을 쓴 직후 확률을 굴려, 걸리면 방금 쓴 카드의 쿨타임이 한 턴 줄어든다.',
  expProcPct: '기술을 쓸 때 확률을 굴린다(한 차례에 한 번까지).',
  expProcAmt: '경험치 발동이 일어났을 때 더하는 양이다.',
};

function detailOf(e: AcornEffect): Omit<AcornDetailLine, 'text'> {
  switch (e.k) {
    case 'stat': return { timing: '영구', note: STAT_NOTE[e.stat] };
    case 'proc': return { timing: '조건', note: `실용신양 · 상표토끼 · 특허랑이를 쓸 때 확률을 굴려, 걸리면 그 기술 효과에 더 얹는다.${cap(ACORN_CAPS.proc)}` };
    case 'reflect': return { timing: '조건', note: '상대 특허랑이의 공격을 받으면(보호막에 막힌 몫까지 쳐서) 공격한 사람의 체력을 깎는다.' };
    case 'expProc': return { timing: '조건', note: '기술을 쓸 때 확률을 굴려, 걸리면 방금 쓴 카드에 경험치가 붙는다.' };
    case 'exp':
    case 'expT':
    case 'expLow': return { timing: '즉시', note: '이 카드를 고르는 순간 한 번 들어간다 — 레벨이 오르면 그 차례부터 바로 쓸 수 있다.' };
    case 'draws': return { timing: '다음 한 번', note: '다음에 장소를 누를 때 그 장소에서 카드가 더 나온다 — 짝이 맞을 기회가 늘어난다.' };
    case 'cd': return { timing: '즉시', note: '고르는 순간 든다. 쿨타임 중인 카드가 없으면 아무 일도 없다.' };
    case 'heal': return { timing: '즉시', note: '시작 체력(화면 목표 점수의 절반) 기준이다. 섬멸전에서는 목표 체력까지만 오른다.' };
    case 'shield': return { timing: '즉시', note: '시작 체력(화면 목표 점수의 절반) 기준이다. 보호막은 특허랑이 공격을 먼저 받아 낸다(출혈은 못 막는다).' };
    case 'cleanse': return { timing: '즉시', note: '부정 효과 = 출혈 · 약화 · 빈틈 · 약점 확대 · 효과 반감 · 회복 효율 감소 · 보호막 감소. 걸린 것이 없으면 아무 일도 없다.' };
    case 'cleanseTurns': return { timing: '즉시', note: '고르는 순간 든다. 걸린 것이 없으면 아무 일도 없다.' };
    case 'purgeMult': return { timing: '즉시', note: '상대들이 디자인어로 쌓아 둔 배율이 ×1로 돌아간다.' };
    case 'boost': return { timing: '다음 한 번', note: '다음에 쓰는 실용신양 · 상표토끼 · 특허랑이 한 번에만 든다.' };
    case 'ward': return { timing: '다음 한 번', note: '피해 감소 다음, 보호막보다 먼저 적용된다.' };
    case 'bleedBlock': return { timing: '충전', note: '내게 걸린 출혈이 들 차례를 통째로 막는다 — 막을 때마다 하나씩 줄어든다.' };
    case 'survive': return { timing: '판에 한 번', note: '쓰러질 공격 · 출혈을 맞아도 그 자리에서 일어난다.' };
    case 'lowHeal': return { timing: '판에 한 번', note: '체력이 시작 체력의 30% 아래로 내려가는 순간 곧바로 회복한다.' };
    case 'periodicExp':
    case 'periodicCleanse': return { timing: '턴마다', note: '고른 턴부터 센다. 정한 횟수를 다 쓰면 끝난다.' };
    // 팀전 전용 카드
    case 'reorder': return { timing: '즉시', note: '지금 바퀴는 그대로 두고, 다음 바퀴가 시작될 때 순서를 새로 뽑는다.' };
    case 'reverse': return { timing: '즉시', note: '다음 차례부터 거꾸로 흐른다. 누군가 다시 고르면 원래대로 돌아온다.' };
    case 'teamFirst': return { timing: '다음 한 번', note: '그 바퀴가 끝나면 원래 순서로 돌아온다.' };
    case 'restAdd': return { timing: '즉시', note: '지금 쉬고 있는 사람에게만 든다. 쉬는 사람이 없으면 아무 일도 없다.' };
    case 'restAura': return { timing: '영구', note: '쓰러져 쉬든 목표 체력을 채워 쉬든 모두 든다.' };
    case 'restCut': return { timing: '즉시', note: '쉬는 팀원이 없으면 아무 일도 없다.' };
    case 'restCutAura':
    case 'returnShield':
    case 'teamStat':
    case 'allyBoost':
    case 'expShare':
    case 'chainBoost': return { timing: '영구', note: '판이 끝날 때까지 이어진다.' };
    case 'gaugeGuard': return { timing: '다음 한 번', note: '휴식은 그대로 한다.' };
    case 'gaugeBonus': return { timing: '다음 한 번', note: '팀원 누가 채워도 한 번만 든다.' };
    case 'gaugeHit': return { timing: '즉시', note: '게이지가 한 칸 남은 팀에는 들지 않는다.' };
    case 'avengeBleed':
    case 'avengeHeal': return { timing: '조건', note: '팀원이 쓰러질 때마다 든다.' };
  }
}

/** 카드 한 장의 자세한 설명 — 효과마다 한 줄(문구 · 언제 · 어떻게) */
export function acornCardDetail(id: string): AcornDetailLine[] {
  return acornEffectsOf(id).map(e => ({ text: acornEffectText(e), ...detailOf(e) }));
}

/** 문구 안의 수치(+30% · −1턴 · 3장 · ×2 …)를 굵게 그리기 위해 나눈다 — 짝수 칸이 글, 홀수 칸이 수치 */
const NUM_RE = /([+−\-×÷]?\d+(?:\.\d+)?\s?(?:%|턴|장|번|회|개)?)/;
export function splitNumbers(text: string): string[] {
  return text.split(NUM_RE);
}
