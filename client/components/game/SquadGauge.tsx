import { useState } from 'react';
import type { ClientGameState, SideId } from 'shared';
import { squadOf } from 'shared';
import { squadColor, squadName } from '@/lib/squads';

/** 팀 게이지(강화전 팀전) — 그 사람이 속한 팀의 이름과 칸. 가득 차면 1위, 비면 전멸이다. 값은 연출 순간까지 가려진 것(withDisplayedSquads) */
export function SquadGauge({ gameState, side, mySide, at }: { gameState: ClientGameState; side: SideId; mySide: SideId | null; at?: 'left' | 'right' }) {
  const id = squadOf(gameState, side);
  const squad = id && gameState.squads![id]!;
  const gauge = squad?.gauge ?? 0;
  // 방금 바뀐 칸만 튄다 — 팀이 바뀌어 새로 그릴 때(부르는 쪽의 key)는 튀지 않는다
  const [prev, setPrev] = useState(gauge);
  const [popped, setPopped] = useState<number | null>(null);
  if (prev !== gauge) {
    setPopped(Math.min(prev, gauge));
    setPrev(gauge);
  }
  if (!id || !squad) return null;
  const name = mySide !== null && squadOf(gameState, mySide) === id ? '우리 팀' : squadName(id);
  return (
    <span className="sqg" data-at={at} style={{ ['--sq' as string]: squadColor(id) }} role="img" aria-label={`${name} 게이지 ${gauge}/${squad.gaugeMax}`}>
      <b>{name}</b>
      <span className="sqg-cells">
        {Array.from({ length: squad.gaugeMax }, (_, i) => (
          <i key={`${i}:${i < gauge}`} data-on={i < gauge || undefined} data-pop={i === popped || undefined} />
        ))}
      </span>
    </span>
  );
}
