import type { Animal, ClientGameState, SideId } from 'shared';
import { cardOpen, enhanceLevelLabel, enhanceMaxLevel, expProgressFor } from 'shared';
import { ampText, cooldownOf, cooldownShownOf } from '@/lib/skills';
import { describeEnhanceSkillShort, describeSkillShort } from '@/lib/skillInfo';

/**
 * 모바일 배치에서 동물 카드 한 장의 상태 — 아이콘의 펼침 창(AnimalRail)과 스와이프로 여는 상세 창(StatusSheet)이 같은 값을 쓴다.
 * gameState는 화면상 값(withDisplayedExp · withDisplayedTeams)이어야 한다 — 카드가 도착하기 전에 경험치가 먼저 오르지 않게.
 */
export interface AnimalStatus {
  level: number;
  levelLabel: string;
  /** 이번 레벨 안에서 쌓은 비율 0~1 */
  pct: number;
  /** "경험치 3 / 10" */
  expText: string;
  /** 배율 · 예약 뽑기 · 쿨타임 · 잠김 — 해당하는 것만 */
  lines: string[];
  /** 아이콘 스티커(디자인어 ×N · 실용신양 +N) */
  sticker: string | null;
  isMax: boolean;
  cooling: number;
  desc: string;
}

export function animalStatus(gameState: ClientGameState, team: SideId, animal: Animal): AnimalStatus {
  const enhance = !!gameState.enhance;
  const exp = gameState.teams[team].exp[animal];
  const { level, inLevel, need } = expProgressFor(enhance, animal, exp);
  const isMax = enhance && level >= enhanceMaxLevel(animal);
  const multiplier = gameState.teams[team].pendingMultiplier;
  const extraDraws = gameState.teams[team].pendingExtraDraws;
  const cooling = enhance ? cooldownOf(gameState, team, animal) : 0;

  const lines: string[] = [];
  if (animal === 'mermaid') lines.push(enhance ? `다음 기술 증폭 ${ampText(true, multiplier)}` : `다음 행동 배율 ×${multiplier}`);
  if (animal === 'sheep') lines.push(`예약 뽑기 +${extraDraws}장`);
  if (!cardOpen(gameState, team, animal)) lines.push('잠김 — Lv.2부터 쓸 수 있어요');
  if (cooling > 0) lines.push(`쿨타임 ${cooldownShownOf(gameState, team, animal)}턴`);

  const sticker =
    animal === 'mermaid' && multiplier > 1
      ? ampText(enhance, multiplier)
      : animal === 'sheep' && extraDraws > 0
        ? `+${extraDraws}`
        : null;

  return {
    level,
    levelLabel: enhance ? enhanceLevelLabel(animal, level) : String(level),
    pct: Math.min(1, inLevel / need),
    expText: `경험치 ${inLevel} / ${need}`,
    lines,
    sticker,
    isMax,
    cooling,
    desc: enhance ? describeEnhanceSkillShort(gameState, team, animal) : describeSkillShort(animal, level),
  };
}
