'use client';

import type { ReactNode } from 'react';
import type { Animal, ClientGameState, SideId } from 'shared';
import { ANIMALS, acornSideOf } from 'shared';
import { SkillDetailBody } from './SkillChoiceBar';
import { AcornSummaryView } from './acorn/AcornLayer';

const ANIMAL_LABEL: Record<Animal, string> = { sheep: '실용신양', rabbit: '상표토끼', mermaid: '디자인어', tiger: '특허랑이' };

/**
 * 플레이어 정보의 자세한 내용 두 칸 — 왼쪽 기술 카드 설명(동물 단추 넷으로 고른다) · 오른쪽 도토리 카드 요약.
 * 상대 정보 카드의 초점 창(OpponentFan)과 모바일 내 정보 창(MyCardSheet)이 함께 쓴다.
 * **두 칸은 따로 스크롤한다**(2026-11-29 요청 — 한 상자로 넘기면 도토리 요약을 보려고 기술 설명까지 밀어 올려야 했다):
 * 동물 단추 · 도토리 머리줄은 칸 위에 서 있고 그 아래(.ofan-info-scroll)만 넘긴다(22-player-cards.css).
 */
export function PlayerInfoCols({
  gameState,
  side,
  skill,
  onSkill,
  acornLabel = '도토리 카드',
  acornAction,
}: {
  gameState: ClientGameState;
  side: SideId;
  skill: Animal;
  onSkill: (animal: Animal) => void;
  acornLabel?: string;
  /** 도토리 머리줄 오른쪽 끝(모바일 내 정보의 [카드 보기]) */
  acornAction?: ReactNode;
}) {
  const acorn = gameState.enhance?.acorn ? acornSideOf(gameState, side) : undefined;
  const count = acorn?.owned.length ?? 0;
  return (
    <div className="ofan-info-cols">
      <section className="ofan-info-skill">
        <div className="ofan-info-tabs" role="tablist" aria-label="기술 카드">
          {ANIMALS.map(a => (
            <button key={a} type="button" role="tab" aria-selected={skill === a} title={ANIMAL_LABEL[a]} onClick={() => onSkill(a)}>
              <img src={`/howto/face_${a}.webp`} alt={ANIMAL_LABEL[a]} draggable={false} />
            </button>
          ))}
        </div>
        <div className="ofan-info-scroll">
          <div className="ofan-info-skill-body acorn-sum-tip-skill">
            <SkillDetailBody gameState={gameState} team={side} animal={skill} />
          </div>
        </div>
      </section>
      {gameState.enhance?.acorn && (
        <section className="ofan-info-acorn">
          <p className="ofan-info-head">
            <span>
              🌰 {acornLabel} <b className="tabular-nums">{count}장</b>
            </span>
            {acornAction}
          </p>
          <div className="ofan-info-scroll">
            {count > 0 ? <AcornSummaryView side={acorn} /> : <p className="ofan-info-none">아직 고른 도토리 카드가 없어요</p>}
          </div>
        </section>
      )}
    </div>
  );
}
