'use client';

import { useEffect, useState } from 'react';
import type { ClientGameState, SideId } from 'shared';
import { opponentOrder } from '@/lib/individual';
import { PlayerCard } from './PlayerCard';

/** 펼친 카드의 순서 — 지금 차례인 상대가 맨 왼쪽, 그다음 차례 순서대로(내 차례면 내 다음 사람부터 — opponentOrder) */
export function fanOrder(gameState: ClientGameState, mySide: SideId | null, activeSide: SideId): SideId[] {
  const base = opponentOrder(gameState, mySide, mySide);
  const at = base.indexOf(activeSide);
  return at <= 0 ? base : [...base.slice(at), ...base.slice(0, at)];
}

/**
 * 상대 정보 카드 펼치기(docs/OPPONENT_CARDS_ROADMAP.md R2~R5) — 오른쪽 상대 칸을 누르면 그 칸에서 **왼쪽으로** 판 위를 덮으며 펼쳐진다.
 * 카드는 도토리 카드 보기 창처럼 겹쳐 놓이고(다섯 장부터 겹치는 .acorn-slot과 같은 식), 지금 차례인 상대가 맨 왼쪽이다.
 *
 * - PC(mode 'hover'): 카드를 가리키면 맨 앞으로 오고 판의 오른쪽이 그 사람으로 바뀐다(onPreview) · 누르면 고정/해제(onPin).
 * - 모바일(mode 'focus'): 한 번 누르면 focus(맨 앞 · 판 오른쪽 미리보기), focus된 카드를 한 번 더 누르면 고정/해제.
 * - 바깥(투명한 막) · Esc로 접는다. 접히면 미리보기를 푼다.
 * 위치는 부모의 CSS가 정한다(className — PC는 판 grid의 board~opp 칸, 모바일은 판 위).
 */
export function OpponentFan({
  open,
  gameState,
  sides,
  activeSide,
  preview,
  pinned,
  mode,
  className = '',
  onPreview,
  onPin,
  onClose,
}: {
  open: boolean;
  gameState: ClientGameState;
  sides: SideId[];
  activeSide: SideId;
  preview: SideId | null;
  pinned: SideId | null;
  mode: 'hover' | 'focus';
  className?: string;
  onPreview: (side: SideId | null) => void;
  onPin: (side: SideId) => void;
  onClose: () => void;
}) {
  const [focus, setFocus] = useState<SideId | null>(null);
  useEffect(() => {
    if (open) return;
    setFocus(null);
    onPreview(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.pause-dim')) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  const front = mode === 'hover' ? preview : focus;
  return (
    <div className={`ofan ${className}`} data-open={open || undefined} inert={!open} aria-hidden={!open}>
      {open && <div className="ofan-scrim" onClick={onClose} onPointerDown={e => e.stopPropagation()} />}
      <div
        className="ofan-panel"
        role="listbox"
        aria-label="상대 정보 카드"
        onPointerLeave={mode === 'hover' ? () => onPreview(null) : undefined}
      >
        <p className="ofan-tip">
          {mode === 'hover' ? '가리키면 판에 그 사람의 정보 · 누르면 고정' : '한 번 누르면 판에 그 사람의 정보 · 한 번 더 누르면 고정'}
        </p>
        <div className="ofan-row" style={{ ['--n' as string]: sides.length }}>
          {sides.map(side => (
            <div key={side} className="ofan-slot" data-front={front === side || undefined}>
              <PlayerCard
                gameState={gameState}
                side={side}
                active={side === activeSide}
                pinned={pinned === side}
                focus={front === side}
                aria-selected={pinned === side}
                onPointerEnter={mode === 'hover' ? e => { if (e.pointerType !== 'touch') onPreview(side); } : undefined}
                onClick={() => {
                  if (mode === 'focus' && focus !== side) {
                    setFocus(side);
                    onPreview(side);
                    return;
                  }
                  onPin(side);
                }}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
