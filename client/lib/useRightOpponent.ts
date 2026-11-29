'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientGameState, SideId } from 'shared';
import { isFinished, opponentOrder } from './individual';
import { clearGameTimeout, gameTimeout } from '@/lib/gameClock';

// 개인전 3명 이상 — 오른쪽 한 칸에 세울 상대(PC 강화 판 IndividualLayout · 모바일 MobileIndividualLayout이 함께 쓴다).
//   ① 지금 차례인 상대, 내 차례에는 직전 상대 그대로.
//   ② 내가 다른 상대를 노리면 그 상대를 ATTACK_SHOW_MS 동안 세워 깎이는 체력 · 붙는 상태를 보여 준다.
//   ③ 세워 둔 상대가 탈락하면(화면에 "n위 · 탈락"이 드러난 순간 — gameState는 withDisplayedFinish를 거친 것)
//      그 문구를 FINISH_HOLD_MS 동안 보여 준 뒤 **차례 순서의 다음 생존 상대**로 바꾼다(2026-11-28 요청).
//      예전에는 그 사람이 다시 차례를 잡을 일이 없어 체력 0인 채로 오른쪽에 남았다.
//   ④ 정보 카드(docs/OPPONENT_CARDS_ROADMAP.md) — 펼친 상대 카드에 hover(모바일 focus)하면 그 사람을 미리 보고(preview),
//      누르면 고정한다(pinned). 우선순위 = 미리보기 › 방금 노린 상대 › 고정 › 자동(①·③). 고정한 사람이 탈락하면 ③과 같이 잠깐 뒤 푼다.

export const ATTACK_SHOW_MS = 4500;
/** 탈락한 상대를 오른쪽에 남겨 두는 시간 — "n위 확정!" 알림(useAnimationQueue RANK_BANNER_DUR 1.7초)이 떠 있는 동안 */
const FINISH_HOLD_MS = 1700;

/** gone 다음 차례부터 한 바퀴 돌며 처음 만나는 생존 상대(나는 뺀다). 없으면 null(판이 끝났다). */
function survivorAfter(state: ClientGameState, gone: SideId, me: SideId | null): SideId | null {
  const order = state.turnOrder;
  const at = order.indexOf(gone);
  for (let i = 1; i <= order.length; i++) {
    const s = order[(at + i) % order.length];
    if (s !== me && s !== gone && !isFinished(state, s)) return s;
  }
  return null;
}

export function useRightOpponent(
  gameState: ClientGameState,
  mySide: SideId | null,
  /** 왼쪽 칸에 선 편(나 — 관전자면 지금 차례인 사람) */
  leftSide: SideId,
  activeSide: SideId,
  /** false면 노린 상대를 잠깐 세우지 않는다(PC는 강화 판에서만 오른쪽이 한 사람이다) */
  attackEnabled = true,
) {
  const opponents = opponentOrder(gameState, mySide, mySide);
  const lastOpp = useRef<SideId | null>(null);
  // 탈락한 사람의 차례(출혈로 쓰러진 그 차례 등)는 기억하지 않는다 — 기억하면 아래 ③에서 바꾼 자리를 다시 덮는다
  if (activeSide !== leftSide && opponents.includes(activeSide) && !isFinished(gameState, activeSide)) {
    lastOpp.current = activeSide;
  }
  let baseRight: SideId | null =
    lastOpp.current && opponents.includes(lastOpp.current)
      ? lastOpp.current
      : (opponents.find(s => !isFinished(gameState, s)) ?? opponents[0] ?? null);

  // ③ 탈락한 상대 — 문구를 잠깐 보인 뒤 다음 생존 상대로
  const gone = baseRight !== null && isFinished(gameState, baseRight) ? baseRight : null;
  const [retired, setRetired] = useState<SideId | null>(null);
  useEffect(() => {
    if (!gone) return;
    const t = gameTimeout(() => setRetired(gone), FINISH_HOLD_MS);
    return () => clearGameTimeout(t);
  }, [gone]);
  if (gone && retired === gone) {
    const next = survivorAfter(gameState, gone, mySide);
    if (next) {
      lastOpp.current = next;
      baseRight = next;
    }
  }

  // ② 노린 상대 — 잠깐 오른쪽을 빌린다. 그 상대가 탈락하면 같은 시간만 보이고 돌려준다.
  const [attackShow, setAttackShow] = useState<SideId | null>(null);
  const attackTimer = useRef(0);
  useEffect(() => () => clearGameTimeout(attackTimer.current), []);
  const attackGone = attackShow !== null && isFinished(gameState, attackShow);
  useEffect(() => {
    if (!attackGone) return;
    clearGameTimeout(attackTimer.current);
    attackTimer.current = gameTimeout(() => setAttackShow(null), FINISH_HOLD_MS);
  }, [attackGone]);
  const showAttacked = useCallback(
    (target: SideId) => {
      if (!attackEnabled || target === baseRight) return;
      setAttackShow(target);
      clearGameTimeout(attackTimer.current);
      attackTimer.current = gameTimeout(() => setAttackShow(null), ATTACK_SHOW_MS);
    },
    [attackEnabled, baseRight],
  );

  // ④ 미리보기 · 고정
  const [preview, setPreview] = useState<SideId | null>(null);
  const [pinned, setPinned] = useState<SideId | null>(null);
  const pinnedGone = pinned !== null && isFinished(gameState, pinned);
  useEffect(() => {
    if (!pinnedGone) return;
    const t = gameTimeout(() => setPinned(null), FINISH_HOLD_MS);
    return () => clearGameTimeout(t);
  }, [pinnedGone]);
  const togglePin = useCallback((side: SideId) => setPinned(p => (p === side ? null : side)), []);
  const validPreview = preview !== null && opponents.includes(preview) ? preview : null;
  const validPinned = pinned !== null && opponents.includes(pinned) ? pinned : null;

  return {
    opponents,
    baseRight,
    rightSide: validPreview ?? attackShow ?? validPinned ?? baseRight,
    attackShow,
    showAttacked,
    preview: validPreview,
    setPreview,
    pinned: validPinned,
    togglePin,
  };
}
