'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ClientGameState, SideId } from 'shared';
import { acornSideOf } from 'shared';
import { sideName } from '@/lib/individual';
import { AcornSummaryView } from './AcornLayer';
import { useTooltipEnabled } from '@/lib/tooltipSettings';

/**
 * 상대 정보 카드의 도토리 카드 요약 툴팁(2026-11-29 요청 — 기술 카드 설명 툴팁처럼). 펼친 상대 카드에 hover(모바일 focus)하거나
 * 대상 고르기에서 노리는 카드 곁에 뜬다. 내용은 도토리 카드 보기 창의 [요약](AcornSummaryView — 같은 효과끼리 합산)과 같다.
 * 펼치기 판은 clip-path로 자기 밖을 자르므로 body로 portal해 카드의 화면 자리(anchor)에 맞춰 놓는다 — 아래에 자리가 있으면 아래, 없으면 위.
 */
/** 설정의 툴팁 '도토리'를 끄면 그리지 않는다(2026-11-29 요청 — lib/tooltipSettings). 마우스를 올려 뜨는 자리에서만 쓴다 */
export function AcornSummaryTip(props: Parameters<typeof AcornSummaryTipBox>[0]) {
  return useTooltipEnabled('acorn') ? <AcornSummaryTipBox {...props} /> : null;
}

function AcornSummaryTipBox({
  gameState,
  side,
  anchor,
  placement = 'below',
  hpLine,
  skill,
}: {
  /** 맨 앞에 보일 기술 설명(모바일 — 정보 카드의 동물 줄을 누르면 그 기술의 자세한 수치, 2026-11-29 요청) */
  skill?: React.ReactNode;
  /** 맨 위 체력 증감 줄(2026-11-29 요청) — 대상 고르기: 이 기술을 맞은 뒤 체력, 펼치기: 이번 차례 끝의 지속 효과(출혈 → 회복) */
  hpLine?: React.ReactNode;
  gameState: ClientGameState;
  side: SideId;
  anchor: HTMLElement | null;
  /**
   * below — 카드 아래 가운데(없으면 위). corner — 카드의 **왼쪽 위 · 오른쪽 위 모서리 바깥**(카드 위에 서서 그 모서리에 맞춘다 — 화면 오른쪽 절반의
   * 카드면 오른쪽 모서리), 위에 자리가 없으면 카드 옆(위 변에 맞춰). PC 펼친 카드 · 도토리 카드 더미가 쓴다 — 아래의 카드 목록 · 기술 카드를 가리지 않게(2026-11-29 요청).
   */
  /** side — 카드 옆(오른쪽, 자리가 없으면 왼쪽) 위 변에 맞춰. 대상 고르기 — 카드 위는 맞은 뒤 체력 줄(TargetPreviewTag) 자리다 */
  placement?: 'below' | 'corner' | 'side';
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const acorn = gameState.enhance?.acorn ? acornSideOf(gameState, side) : undefined;
  const count = acorn?.owned.length ?? 0;

  useLayoutEffect(() => {
    const el = box.current;
    if (!anchor || !el) return;
    const r = anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const gap = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const clampX = (x: number) => Math.max(8, Math.min(vw - w - 8, x));
    if (placement === 'side' || placement === 'corner') {
      const rightHalf = r.left + r.width / 2 > vw / 2;
      if (placement === 'corner' && r.top - gap - h >= 8) {
        setPos({ left: clampX(rightHalf ? r.right - w : r.left), top: r.top - gap - h });
      } else {
        const sx = rightHalf ? r.left - gap - w : r.right + gap;
        const fits = sx >= 8 && sx + w <= vw - 8;
        setPos({ left: clampX(fits ? sx : rightHalf ? r.right + gap : r.left - gap - w), top: Math.max(8, Math.min(vh - h - 8, r.top)) });
      }
      return;
    }
    const left = clampX(r.left + r.width / 2 - w / 2);
    const below = r.bottom + gap;
    const top = below + h <= vh - 8 ? below : Math.max(8, r.top - gap - h);
    setPos({ left, top });
  }, [anchor, side, count, placement, hpLine, skill]);

  if (!gameState.enhance || !anchor || typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={box}
      className="acorn-sum-tip"
      role="tooltip"
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }}
    >
      {skill && <div className="acorn-sum-tip-skill">{skill}</div>}
      {hpLine && <div className="acorn-sum-tip-hp">{hpLine}</div>}
      <p className="acorn-sum-tip-head">
        🌰 {sideName(gameState, side)}의 도토리 카드 <b className="tabular-nums">{count}장</b>
      </p>
      {count > 0 ? <AcornSummaryView side={acorn} /> : <p className="acorn-sum-tip-none">아직 고른 도토리 카드가 없어요</p>}
    </div>,
    document.body,
  );
}
