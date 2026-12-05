'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientGameState, SideId } from 'shared';
import { isFinished } from './individual';
import { clearGameTimeout, gameTimeout } from '@/lib/gameClock';

// 여럿이 나눠 쓰는 칸 하나의 **맨 위 카드** — 오른쪽(상대)과 강화전 팀전의 왼쪽(우리 팀)이 함께 쓴다(PC IndividualLayout · 폰 MobileIndividualLayout).
//   ① 지금 차례인 사람. 아니면 — 주인(home)이 있는 칸은 그 사람(왼쪽 = 나), 없는 칸은 직전에 둔 사람(오른쪽).
//   ② 내가 다른 상대를 노리면 그 상대를 ATTACK_SHOW_MS 동안 세워 깎이는 체력 · 붙는 상태를 보여 준다.
//   ③ 세워 둔 상대가 탈락하면(화면에 "n위 · 탈락"이 드러난 순간 — gameState는 withDisplayedFinish를 거친 것)
//      그 문구를 FINISH_HOLD_MS 동안 보여 준 뒤 **차례 순서의 다음 생존 상대**로 바꾼다(2026-11-28 요청).
//      예전에는 그 사람이 다시 차례를 잡을 일이 없어 체력 0인 채로 오른쪽에 남았다.
//   ④ 정보 카드(docs/OPPONENT_CARDS_ROADMAP.md) — 펼친 상대 카드에 hover(모바일 focus)하면 그 사람을 미리 보고(preview),
//      누르면 고정한다(pinned). 우선순위 = 미리보기 › 방금 노린 상대 › 고정 › 자동(①·③). 고정한 사람이 탈락하면 ③과 같이 잠깐 뒤 푼다.

export const ATTACK_SHOW_MS = 4500;
/** 탈락한 상대를 오른쪽에 남겨 두는 시간 — "n위 확정!" 알림(useAnimationQueue RANK_BANNER_DUR 1.7초)이 떠 있는 동안 */
const FINISH_HOLD_MS = 1700;

/** gone 다음 차례부터 한 바퀴 돌며 처음 만나는 생존자. 없으면 null(판이 끝났다). */
function survivorAfter(state: ClientGameState, gone: SideId, pool: readonly SideId[]): SideId | null {
  const order = state.turnOrder;
  const at = order.indexOf(gone);
  for (let i = 1; i <= order.length; i++) {
    const s = order[(at + i) % order.length];
    if (s !== gone && pool.includes(s) && !isFinished(state, s)) return s;
  }
  return null;
}

export function useTopCard({ gameState, pool: opponents, home = null, skip = null, activeSide, settling, forced }: {
  gameState: ClientGameState;
  /** 이 칸에 설 수 있는 사람들(lib/squads.ts의 boardSides) */
  pool: readonly SideId[];
  /** 이 칸의 주인 — 주면 평소에 이 사람이 선다 */
  home?: SideId | null;
  /** 다른 칸에 이미 선 사람(관전자의 왼쪽) — 여기에는 세우지 않는다 */
  skip?: SideId | null;
  activeSide: SideId;
  /** 연출 중(animState.isSettling) — 노린 상대는 그 연출이 다 끝날 때까지 세워 둔다(아래 ②) */
  settling: boolean;
  /**
   * ⓪ 지금 순위가 정해지는 사람(마무리 연출 animState.finisher → "n위 확정!" animState.rankBanner) — 무엇보다 먼저 오른쪽에 세운다(2026-11-30 요청:
   * 화면에 없는 사람이 쓰러지면 마무리 연출이 그릴 체력 막대가 없어 소리만 났다). 연출이 끝나면 다시 아래 규칙대로.
   */
  forced: SideId | null;
}) {
  const lastOpp = useRef<SideId | null>(null);
  // 탈락한 사람의 차례(출혈로 쓰러진 그 차례 등)는 기억하지 않는다 — 기억하면 아래 ③에서 바꾼 자리를 다시 덮는다
  const turnHere = activeSide !== skip && opponents.includes(activeSide) && !isFinished(gameState, activeSide);
  if (turnHere) lastOpp.current = activeSide;
  let baseRight: SideId | null = home !== null
    ? (turnHere ? activeSide : home)
    : lastOpp.current && opponents.includes(lastOpp.current)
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
    const next = survivorAfter(gameState, gone, opponents);
    if (next) {
      lastOpp.current = next;
      baseRight = next;
    }
  }

  // ② 노린 상대 — 잠깐 오른쪽을 빌린다. 그 상대가 탈락하면 "n위 · 탈락"을 같은 시간만 보이고 돌려준다.
  //    ⚠️ 돌려주는 것은 **연출이 끝난 뒤**다(2026-11-29 요청): 그 공격이 판을 정하면 마무리 연출(4.48초) + 발톱 + 순위 알림이 7초를 넘는데,
  //    ATTACK_SHOW_MS가 먼저 지나 쓰러지는 상대가 연출 도중 다른 사람으로 바뀌어 "다음 차례가 먼저 진행"된 것처럼 보였다.
  const [attackShow, setAttackShow] = useState<SideId | null>(null);
  const [attackDue, setAttackDue] = useState(false); // 보일 시간이 다 됐다 — 연출이 끝나면 돌려준다
  const attackTimer = useRef(0);
  useEffect(() => () => clearGameTimeout(attackTimer.current), []);
  const attackGone = attackShow !== null && isFinished(gameState, attackShow);
  useEffect(() => {
    if (!attackGone) return;
    clearGameTimeout(attackTimer.current);
    attackTimer.current = gameTimeout(() => setAttackDue(true), FINISH_HOLD_MS);
  }, [attackGone]);
  useEffect(() => {
    if (!attackDue || settling) return;
    setAttackShow(null);
    setAttackDue(false);
  }, [attackDue, settling]);
  const showAttacked = useCallback(
    (target: SideId) => {
      if (target === baseRight) return;
      setAttackShow(target);
      setAttackDue(false);
      clearGameTimeout(attackTimer.current);
      attackTimer.current = gameTimeout(() => setAttackDue(true), ATTACK_SHOW_MS);
    },
    [baseRight],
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
  const validForced = forced !== null && forced !== skip && opponents.includes(forced) ? forced : null;

  return {
    top: validForced ?? validPreview ?? attackShow ?? validPinned ?? baseRight,
    attackShow,
    showAttacked,
    preview: validPreview,
    setPreview,
    pinned: validPinned,
    togglePin,
  };
}
