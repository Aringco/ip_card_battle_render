'use client';

import { useState } from 'react';
import type { Animal, ClientGameState, SideId } from 'shared';
import type { AnimationState } from '@/hooks/useAnimationQueue';
import { finishTone, sideColor } from '@/lib/individual';
import { SelfPanel } from '../SelfPanel';
import { TipHpLine } from '../TipHpLine';
import { PlayerInfoCols } from '../PlayerInfoCols';
import { openAcornShelf } from '../acorn/AcornLayer';

/**
 * 모바일 개인전 — 왼쪽 → 오른쪽으로 밀면 펼쳐지는 **내 정보**(2026-11-29 요청): 왼쪽은 내 플레이어 카드(판의 정보 카드와 같은 SelfPanel),
 * 오른쪽은 차례 끝 체력 증감 + 두 칸(PlayerInfoCols — 상대 정보 카드의 초점 창과 같은 것): 기술 카드 설명 · 내 도토리 카드 요약(같은 효과끼리 합산)과
 * [카드 보기](도토리 카드 보기 창). 두 칸은 따로 스크롤한다(2026-11-29 요청).
 * 아래 줄의 [내 도토리 카드] 단추는 이것으로 대신한다 — 얻기 연출의 빛은 왼쪽 동물 열로 날아 들어간다(MobileIndividualLayout의 .m-acorn-dock).
 * 반대로 밀거나 바깥을 누르면 닫힌다(PANEL_AREA mine — .m-mine).
 */
export function MyCardSheet({
  open,
  gameState,
  animState,
  side,
  mySide,
}: {
  open: boolean;
  gameState: ClientGameState;
  animState: AnimationState;
  side: SideId;
  mySide: SideId | null;
}) {
  // 기술 칸이 보이는 기술 — 동물 단추나 카드의 동물 줄을 누르면 그 기술의 자세한 수치(2026-11-29 요청 — 게임 화면의 동물 아이콘을 눌렀을 때와 같은 내용)
  const [skill, setSkill] = useState<Animal>('sheep');
  return (
    <div className="m-mine" data-open={open || undefined} inert={!open} aria-hidden={!open}>
      <div className="m-mine-panel" role="dialog" aria-label="내 정보">
        <p className="m-mine-hint">← 밀어서 닫기</p>
        <div className="m-mine-body">
          {/* 틀(.pcard-frame)의 안여백 %는 감싼 상자의 폭을 따른다 — 넓은 줄에 곧바로 두면 테두리가 두껍게 부풀었다. 카드 크기의 상자로 한 겹 감싼다 */}
          <div className="m-mine-card">
            <div className="pcard-frame m-mine-frame" data-finish={finishTone(gameState, side)} style={{ ['--pc' as string]: sideColor(gameState, side) }}>
              <SelfPanel side={side} mySide={mySide} gameState={gameState} animState={animState} card hpBar anchors={false} onAnimalTap={setSkill} />
            </div>
          </div>
          <div className="ofan-info m-mine-info">
            <div className="ofan-info-hp"><TipHpLine gameState={gameState} side={side} /></div>
            <PlayerInfoCols
              gameState={gameState}
              side={side}
              skill={skill}
              onSkill={setSkill}
              acornLabel="내 도토리 카드"
              acornAction={
                <button type="button" className="m-mine-acorn-open" onClick={() => openAcornShelf(side, 'cards')}>
                  카드 보기
                </button>
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}
