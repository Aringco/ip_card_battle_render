'use client';

import { useState } from 'react';
import type { ClientGameState, SideId } from 'shared';
import type { AnimationState } from '@/hooks/useAnimationQueue';
import { finishTone, isFinished, sideColor } from '@/lib/individual';
import { SelfPanel } from './SelfPanel';

/** 아래에 깔리는 카드 층 — 이 이상은 그리지 않는다 */
const MAX_LAYERS = 6;

/**
 * PC 강화 판 오른쪽 상대 칸 — 정보 카드 더미(2026-11-29 요청, docs/OPPONENT_CARDS_ROADMAP.md).
 *
 * - 맨 위 = 지금 보이는 상대(rightSide)의 정보 카드(도토리 카드와 같은 틀 `.pcard-frame` 안의 SelfPanel).
 * - 상대가 셋 이상이면 그 아래에 나머지 상대의 카드가 **도토리 카드 더미처럼** 가장자리만 보이는 층으로 쌓인다(그 사람 색, 차례 순서 —
 *   맨 위 바로 아래가 다음 차례, 맨 아래가 방금 둔 사람).
 * - 상대의 차례가 되어 맨 위가 바뀌면 옛 카드가 아래로 내려가 더미 밑으로 들어가고, 새 카드가 올라온다(차례가 바뀐 것을 알린다).
 *   hover 미리보기 · 고정으로 바뀐 것은 움직이지 않는다 — 차례(turnKey)가 바뀐 그 렌더에서 바뀐 것만 움직인다.
 */
export function OpponentStack({
  gameState,
  animState,
  mySide,
  sides,
  top,
  turnKey,
  pinned,
  onPinClick,
  edge = 'right',
}: {
  /** 왼쪽 = 강화전 팀전의 우리 팀(층이 왼쪽 바깥으로 · 핀 없음) */
  edge?: 'left' | 'right';
  gameState: ClientGameState;
  animState: AnimationState;
  mySide: SideId | null;
  /** 상대들(차례 순서 — 지금 차례가 맨 앞, fanOrder) */
  sides: SideId[];
  top: SideId;
  /** 화면상 차례 — 이것이 바뀐 렌더에서 맨 위가 바뀌면 카드가 돈다 */
  turnKey: SideId;
  pinned?: boolean;
  onPinClick?: () => void;
}) {
  // 맨 위가 바뀐 순간 — 렌더 도중 보정(이펙트에서 하면 새 카드가 한 프레임 먼저 그려진다)
  const [prev, setPrev] = useState({ top, turnKey });
  const [leaving, setLeaving] = useState<{ side: SideId; n: number } | null>(null);
  if (prev.top !== top || prev.turnKey !== turnKey) {
    if (prev.top !== top && prev.turnKey !== turnKey) setLeaving(l => ({ side: prev.top, n: (l?.n ?? 0) + 1 }));
    setPrev({ top, turnKey });
  }

  // 아래 층 — 맨 위 다음 차례부터(가까운 층이 먼저), 순위가 정해진 사람은 뺀다
  const at = sides.indexOf(top);
  const rest = at < 0 ? sides.filter(s => s !== top) : [...sides.slice(at + 1), ...sides.slice(0, at)];
  const layers = sides.length >= (gameState.squads ? 2 : 3) ? rest.filter(s => !isFinished(gameState, s)).slice(0, MAX_LAYERS) : [];
  const n = layers.length;

  return (
    <div className="pstack" data-at={edge} style={{ ['--layers' as string]: n }}>
      {/* 아래 층 — 맨 아래(먼 층)부터 그려 가까운 층이 위에 온다 */}
      {[...layers].reverse().map(s => {
        const i = layers.indexOf(s) + 1;
        return <span key={s} className="pstack-sheet" style={{ ['--i' as string]: i, ['--pc' as string]: sideColor(gameState, s) }} aria-hidden />;
      })}
      {leaving && leaving.side !== top && (
        <div
          key={`leave-${leaving.n}`}
          className="pcard-frame pstack-card pstack-leaving"
          data-finish={finishTone(gameState, leaving.side)}
          style={{ ['--pc' as string]: sideColor(gameState, leaving.side) }}
          onAnimationEnd={e => { if (e.target === e.currentTarget) setLeaving(null); }}
          aria-hidden
        >
          <SelfPanel side={leaving.side} mySide={mySide} gameState={gameState} animState={animState} opponent card anchors={false} />
        </div>
      )}
      {/* key — 맨 위 사람이 바뀌면 새로 그린다(직전 사람과의 레벨 차이를 레벨업으로 읽지 않게) */}
      <div
        key={top}
        className="pcard-frame pstack-card pstack-top"
        data-rise={leaving ? '' : undefined}
        data-finish={finishTone(gameState, top)}
        style={{ ['--pc' as string]: sideColor(gameState, top) }}
      >
        <SelfPanel side={top} mySide={mySide} gameState={gameState} animState={animState} opponent card pinned={pinned} onPinClick={onPinClick} />
      </div>
    </div>
  );
}
